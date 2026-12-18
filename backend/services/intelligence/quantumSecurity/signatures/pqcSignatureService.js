const crypto = require("crypto");
const { ml_dsa44, ml_dsa65, ml_dsa87 } = require("@noble/post-quantum/ml-dsa.js");
const QuantumKeyRecord = require("../../../../models/QuantumKeyRecord");
const QuantumSignatureRecord = require("../../../../models/QuantumSignatureRecord");
const { encryptPrivateKey, decryptPrivateKey, sanitizeKeyRecord } = require("../keyVaultHelper");

const ML_DSA_PARAMS = {
    "ML-DSA-44": { impl: ml_dsa44, standard: "NIST FIPS 204 (Category 2)" },
    "ML-DSA-65": { impl: ml_dsa65, standard: "NIST FIPS 204 (Category 3)" },
    "ML-DSA-87": { impl: ml_dsa87, standard: "NIST FIPS 204 (Category 5)" },
};

function canonicalSerialize(value) {
    if (value === null || typeof value !== "object") {
        return JSON.stringify(value);
    }
    if (Array.isArray(value)) {
        return `[${value.map((item) => canonicalSerialize(item)).join(",")}]`;
    }
    const keys = Object.keys(value).sort();
    const entries = keys
        .filter((k) => value[k] !== undefined)
        .map((k) => `${JSON.stringify(k)}:${canonicalSerialize(value[k])}`);
    return `{${entries.join(",")}}`;
}

function sha256Hex(str) {
    return crypto.createHash("sha256").update(str, "utf8").digest("hex");
}

function getDsaSpec(algorithm = "ML-DSA-65") {
    const spec = ML_DSA_PARAMS[algorithm];
    if (!spec) {
        const err = new Error(`Unsupported ML-DSA algorithm '${algorithm}'. Supported: ML-DSA-44, ML-DSA-65, ML-DSA-87.`);
        err.statusCode = 400;
        throw err;
    }
    return spec;
}

async function generateMlDsaKeyPair(userId, { algorithm = "ML-DSA-65", rotate = false } = {}) {
    const spec = getDsaSpec(algorithm);
    const activeKeys = await QuantumKeyRecord.find({ user: userId, purpose: "ML-DSA", status: "ACTIVE" }).sort({ createdAt: -1 });

    if (activeKeys.length > 0 && !rotate) {
        const err = new Error("An active ML-DSA signing key already exists. Use explicit key rotation to generate a new key.");
        err.statusCode = 409;
        throw err;
    }

    const rotatedFromKeyId = activeKeys[0]?.keyId || null;
    if (rotate && activeKeys.length > 0) {
        await QuantumKeyRecord.updateMany(
            { user: userId, purpose: "ML-DSA", status: "ACTIVE" },
            { $set: { status: "ROTATED" } }
        );
    }

    const kp = spec.impl.keygen();
    const keyId = `mldsa_${crypto.randomBytes(8).toString("hex")}`;
    const publicKeyB64 = Buffer.from(kp.publicKey).toString("base64");
    const publicKeyFingerprint = sha256Hex(publicKeyB64).slice(0, 32);

    let encryptedPrivateKey;
    try {
        encryptedPrivateKey = encryptPrivateKey(kp.secretKey, {
            userId: String(userId),
            keyId,
            algorithm,
        });
    } finally {
        if (kp.secretKey && typeof kp.secretKey.fill === "function") kp.secretKey.fill(0);
    }

    const doc = await QuantumKeyRecord.create({
        user: userId,
        keyId,
        purpose: "ML-DSA",
        algorithm,
        standard: spec.standard,
        status: "ACTIVE",
        publicKeyB64,
        publicKeyFingerprint,
        rotatedFromKeyId,
        encryptedPrivateKey,
    });

    return sanitizeKeyRecord(doc);
}

async function listUserMlDsaKeys(userId) {
    const docs = await QuantumKeyRecord.find({ user: userId, purpose: "ML-DSA" }).sort({ createdAt: -1 }).lean();
    return docs.map(sanitizeKeyRecord);
}

async function signInvestigationArtifact(investigation, userId, { artifactType = "quantum_security_report", payload, keyId = null } = {}) {
    if (!payload || typeof payload !== "object") {
        const err = new Error("Artifact payload object is required for signing.");
        err.statusCode = 400;
        throw err;
    }

    const query = keyId
        ? { user: userId, purpose: "ML-DSA", keyId, status: "ACTIVE" }
        : { user: userId, purpose: "ML-DSA", status: "ACTIVE" };
    const keyDoc = await QuantumKeyRecord.findOne(query).select("+encryptedPrivateKey").sort({ createdAt: -1 });
    if (!keyDoc) {
        const err = new Error("No active ML-DSA signing key found. Generate a signing key first.");
        err.statusCode = 400;
        throw err;
    }

    const spec = getDsaSpec(keyDoc.algorithm);
    const canonicalPayload = canonicalSerialize(payload);
    const objectHashSha256 = sha256Hex(canonicalPayload);
    const msgBytes = new Uint8Array(Buffer.from(canonicalPayload, "utf8"));

    let secretKey = null;
    let sigBytes = null;
    try {
        secretKey = decryptPrivateKey(keyDoc.encryptedPrivateKey, {
            userId: String(userId),
            keyId: keyDoc.keyId,
            algorithm: keyDoc.algorithm,
        });
        sigBytes = spec.impl.sign(msgBytes, secretKey);
    } finally {
        if (secretKey && typeof secretKey.fill === "function") secretKey.fill(0);
    }

    const signatureId = `sig_${crypto.randomBytes(8).toString("hex")}`;
    const signatureB64 = Buffer.from(sigBytes).toString("base64");
    const signedAt = new Date();

    const sigDoc = await QuantumSignatureRecord.create({
        investigationId: investigation._id,
        user: userId,
        signatureId,
        artifactType,
        algorithm: keyDoc.algorithm,
        keyId: keyDoc.keyId,
        publicKeyB64: keyDoc.publicKeyB64,
        objectHashSha256,
        canonicalPayload,
        signatureB64,
        signedAt,
        lastVerifiedAt: signedAt,
        lastVerificationValid: true,
    });

    return {
        signatureId: sigDoc.signatureId,
        artifactType: sigDoc.artifactType,
        algorithm: sigDoc.algorithm,
        keyId: sigDoc.keyId,
        publicKeyB64: sigDoc.publicKeyB64,
        objectHashSha256: sigDoc.objectHashSha256,
        signatureB64: sigDoc.signatureB64,
        signedAt: sigDoc.signedAt,
        verified: true,
        disclaimer: sigDoc.disclaimer,
    };
}

function verifyDetachedPayload({ canonicalPayload, payload, signatureB64, publicKeyB64, algorithm }) {
    const spec = getDsaSpec(algorithm);
    const serialized = canonicalPayload !== undefined ? String(canonicalPayload) : canonicalSerialize(payload);
    const msgBytes = new Uint8Array(Buffer.from(serialized, "utf8"));
    const sigBytes = new Uint8Array(Buffer.from(signatureB64, "base64"));
    const pkBytes = new Uint8Array(Buffer.from(publicKeyB64, "base64"));
    let valid = false;
    try {
        valid = Boolean(spec.impl.verify(sigBytes, msgBytes, pkBytes));
    } catch {
        valid = false;
    }
    return {
        valid,
        algorithm,
        objectHashSha256: sha256Hex(serialized),
    };
}

async function verifySignatureRecord(investigationId, signatureId, { overridePayload = null, overrideSignatureB64 = null } = {}) {
    const sigDoc = await QuantumSignatureRecord.findOne({ investigationId, signatureId });
    if (!sigDoc) {
        const err = new Error("Signature record not found for this investigation.");
        err.statusCode = 404;
        throw err;
    }

    const res = verifyDetachedPayload({
        canonicalPayload: overridePayload !== null ? canonicalSerialize(overridePayload) : sigDoc.canonicalPayload,
        signatureB64: overrideSignatureB64 !== null ? overrideSignatureB64 : sigDoc.signatureB64,
        publicKeyB64: sigDoc.publicKeyB64,
        algorithm: sigDoc.algorithm,
    });

    const verifiedAt = new Date();
    if (overridePayload === null && overrideSignatureB64 === null) {
        sigDoc.lastVerifiedAt = verifiedAt;
        sigDoc.lastVerificationValid = res.valid;
        await sigDoc.save();
    }

    return {
        signatureId: sigDoc.signatureId,
        artifactType: sigDoc.artifactType,
        algorithm: sigDoc.algorithm,
        keyId: sigDoc.keyId,
        objectHashSha256: res.objectHashSha256,
        expectedHashSha256: sigDoc.objectHashSha256,
        valid: res.valid,
        verifiedAt,
        disclaimer: sigDoc.disclaimer,
    };
}

async function listInvestigationSignatures(investigationId) {
    const docs = await QuantumSignatureRecord.find({ investigationId }).sort({ signedAt: -1 }).lean();
    return docs.map((d) => ({
        signatureId: d.signatureId,
        artifactType: d.artifactType,
        algorithm: d.algorithm,
        keyId: d.keyId,
        objectHashSha256: d.objectHashSha256,
        signedAt: d.signedAt,
        lastVerifiedAt: d.lastVerifiedAt,
        lastVerificationValid: d.lastVerificationValid,
        disclaimer: d.disclaimer,
    }));
}

module.exports = {
    ML_DSA_PARAMS,
    canonicalSerialize,
    generateMlDsaKeyPair,
    listUserMlDsaKeys,
    signInvestigationArtifact,
    verifyDetachedPayload,
    verifySignatureRecord,
    listInvestigationSignatures,
};
