const crypto = require("crypto");
const { ml_kem512, ml_kem768, ml_kem1024 } = require("@noble/post-quantum/ml-kem.js");
const QuantumKeyRecord = require("../../../../models/QuantumKeyRecord");
const QuantumProtectedEvidence = require("../../../../models/QuantumProtectedEvidence");
const { encryptPrivateKey, decryptPrivateKey, sanitizeKeyRecord } = require("../keyVaultHelper");

const ML_KEM_PARAMS = {
    "ML-KEM-512": { impl: ml_kem512, standard: "NIST FIPS 203 (Category 1)" },
    "ML-KEM-768": { impl: ml_kem768, standard: "NIST FIPS 203 (Category 3)" },
    "ML-KEM-1024": { impl: ml_kem1024, standard: "NIST FIPS 203 (Category 5)" },
};

function getKemSpec(algorithm = "ML-KEM-768") {
    const spec = ML_KEM_PARAMS[algorithm];
    if (!spec) {
        const err = new Error(`Unsupported ML-KEM algorithm '${algorithm}'. Supported: ML-KEM-512, ML-KEM-768, ML-KEM-1024.`);
        err.statusCode = 400;
        throw err;
    }
    return spec;
}

function deriveDekWrapKey(sharedSecret, wrapSalt, aad) {
    const info = Buffer.from(`ForenX-MLKEM-DEK-Wrap-v1:${aad}`, "utf8");
    return Buffer.from(crypto.hkdfSync("sha256", Buffer.from(sharedSecret), wrapSalt, info, 32));
}

async function generateMlKemKeyPair(userId, { algorithm = "ML-KEM-768", rotate = false } = {}) {
    const spec = getKemSpec(algorithm);
    const activeKeys = await QuantumKeyRecord.find({ user: userId, purpose: "ML-KEM", status: "ACTIVE" }).sort({ createdAt: -1 });

    if (activeKeys.length > 0 && !rotate) {
        const err = new Error("An active ML-KEM key already exists. Use explicit key rotation to generate a new key.");
        err.statusCode = 409;
        throw err;
    }

    const rotatedFromKeyId = activeKeys[0]?.keyId || null;
    if (rotate && activeKeys.length > 0) {
        await QuantumKeyRecord.updateMany(
            { user: userId, purpose: "ML-KEM", status: "ACTIVE" },
            { $set: { status: "ROTATED" } }
        );
    }

    const kp = spec.impl.keygen();
    const keyId = `mlkem_${crypto.randomBytes(8).toString("hex")}`;
    const publicKeyB64 = Buffer.from(kp.publicKey).toString("base64");
    const publicKeyFingerprint = crypto.createHash("sha256").update(publicKeyB64, "utf8").digest("hex").slice(0, 32);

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
        purpose: "ML-KEM",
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

async function listUserMlKemKeys(userId) {
    const docs = await QuantumKeyRecord.find({ user: userId, purpose: "ML-KEM" }).sort({ createdAt: -1 }).lean();
    return docs.map(sanitizeKeyRecord);
}

async function protectInvestigationEvidence(
    investigation,
    userId,
    { evidenceLabel, evidencePayload, sourceEvidenceId = null, provenance = null, keyId = null } = {}
) {
    if (!evidenceLabel || typeof evidenceLabel !== "string" || !evidenceLabel.trim()) {
        const err = new Error("evidenceLabel is required.");
        err.statusCode = 400;
        throw err;
    }
    if (evidencePayload === undefined || evidencePayload === null) {
        const err = new Error("evidencePayload is required for encryption.");
        err.statusCode = 400;
        throw err;
    }

    const query = keyId
        ? { user: userId, purpose: "ML-KEM", keyId, status: "ACTIVE" }
        : { user: userId, purpose: "ML-KEM", status: "ACTIVE" };
    const keyDoc = await QuantumKeyRecord.findOne(query).sort({ createdAt: -1 });
    if (!keyDoc) {
        const err = new Error("No active ML-KEM key found. Generate an ML-KEM key first.");
        err.statusCode = 400;
        throw err;
    }

    const spec = getKemSpec(keyDoc.algorithm);
    const protectionId = `qev_${crypto.randomBytes(8).toString("hex")}`;
    const aad = `${String(investigation._id)}:${protectionId}:${keyDoc.keyId}:${keyDoc.algorithm}`;
    const aadBuf = Buffer.from(aad, "utf8");

    const dek = crypto.randomBytes(32);
    const payloadIv = crypto.randomBytes(12);
    const wrapSalt = crypto.randomBytes(16);
    const wrappedDekIv = crypto.randomBytes(12);
    const pkBytes = new Uint8Array(Buffer.from(keyDoc.publicKeyB64, "base64"));

    let sharedSecret = null;
    let kek = null;
    try {
        // 1. Encrypt evidence payload with AES-256-GCM using random DEK
        const payloadCipher = crypto.createCipheriv("aes-256-gcm", dek, payloadIv);
        payloadCipher.setAAD(aadBuf);
        const plaintextBuf = Buffer.from(JSON.stringify(evidencePayload), "utf8");
        const payloadCiphertext = Buffer.concat([payloadCipher.update(plaintextBuf), payloadCipher.final()]);
        const payloadTag = payloadCipher.getAuthTag();

        // 2. ML-KEM encapsulation -> sharedSecret + kemCiphertext
        const encap = spec.impl.encapsulate(pkBytes);
        sharedSecret = encap.sharedSecret;

        // 3. Derive KEK via HKDF-SHA256 & wrap DEK with AES-256-GCM
        kek = deriveDekWrapKey(sharedSecret, wrapSalt, aad);
        const wrapCipher = crypto.createCipheriv("aes-256-gcm", kek, wrappedDekIv);
        wrapCipher.setAAD(aadBuf);
        const wrappedDekCiphertext = Buffer.concat([wrapCipher.update(dek), wrapCipher.final()]);
        const wrappedDekTag = wrapCipher.getAuthTag();

        const doc = await QuantumProtectedEvidence.create({
            investigationId: investigation._id,
            user: userId,
            protectionId,
            evidenceLabel: evidenceLabel.trim(),
            sourceEvidenceId,
            provenance,
            kemAlgorithm: keyDoc.algorithm,
            aeadAlgorithm: "AES-256-GCM",
            keyId: keyDoc.keyId,
            kemCiphertextB64: Buffer.from(encap.cipherText).toString("base64"),
            wrapSaltB64: wrapSalt.toString("base64"),
            wrappedDekIvB64: wrappedDekIv.toString("base64"),
            wrappedDekTagB64: wrappedDekTag.toString("base64"),
            wrappedDekCiphertextB64: wrappedDekCiphertext.toString("base64"),
            payloadIvB64: payloadIv.toString("base64"),
            payloadTagB64: payloadTag.toString("base64"),
            payloadCiphertextB64: payloadCiphertext.toString("base64"),
            aad,
            protectedAt: new Date(),
            history: [{ action: "ENCRYPT", keyId: keyDoc.keyId, actor: userId, at: new Date() }],
        });

        return formatProtectedEvidenceMetadata(doc);
    } finally {
        dek.fill(0);
        if (kek) kek.fill(0);
        if (sharedSecret && typeof sharedSecret.fill === "function") sharedSecret.fill(0);
    }
}

async function decryptProtectedEvidence(investigation, userId, protectionId) {
    const doc = await QuantumProtectedEvidence.findOne({ investigationId: investigation._id, protectionId });
    if (!doc) {
        const err = new Error("Protected evidence record not found.");
        err.statusCode = 404;
        throw err;
    }
    if (String(doc.user) !== String(userId)) {
        const err = new Error("Not authorized to decrypt this evidence.");
        err.statusCode = 403;
        throw err;
    }

    const keyDoc = await QuantumKeyRecord.findOne({
        user: userId,
        purpose: "ML-KEM",
        keyId: doc.keyId,
        status: { $in: ["ACTIVE", "ROTATED"] },
    }).select("+encryptedPrivateKey");

    if (!keyDoc) {
        const err = new Error("ML-KEM decryption key is missing or revoked.");
        err.statusCode = 403;
        throw err;
    }

    const spec = getKemSpec(doc.kemAlgorithm);
    const aadBuf = Buffer.from(doc.aad, "utf8");
    const kemCiphertext = new Uint8Array(Buffer.from(doc.kemCiphertextB64, "base64"));
    const wrapSalt = Buffer.from(doc.wrapSaltB64, "base64");

    let secretKey = null;
    let sharedSecret = null;
    let kek = null;
    let dek = null;
    try {
        secretKey = decryptPrivateKey(keyDoc.encryptedPrivateKey, {
            userId: String(userId),
            keyId: keyDoc.keyId,
            algorithm: keyDoc.algorithm,
        });
        sharedSecret = spec.impl.decapsulate(kemCiphertext, secretKey);
        kek = deriveDekWrapKey(sharedSecret, wrapSalt, doc.aad);

        const wrapDecipher = crypto.createDecipheriv(
            "aes-256-gcm",
            kek,
            Buffer.from(doc.wrappedDekIvB64, "base64")
        );
        wrapDecipher.setAAD(aadBuf);
        wrapDecipher.setAuthTag(Buffer.from(doc.wrappedDekTagB64, "base64"));
        dek = Buffer.concat([
            wrapDecipher.update(Buffer.from(doc.wrappedDekCiphertextB64, "base64")),
            wrapDecipher.final(),
        ]);

        const payloadDecipher = crypto.createDecipheriv(
            "aes-256-gcm",
            dek,
            Buffer.from(doc.payloadIvB64, "base64")
        );
        payloadDecipher.setAAD(aadBuf);
        payloadDecipher.setAuthTag(Buffer.from(doc.payloadTagB64, "base64"));
        const plaintextBuf = Buffer.concat([
            payloadDecipher.update(Buffer.from(doc.payloadCiphertextB64, "base64")),
            payloadDecipher.final(),
        ]);

        const plaintextPayload = JSON.parse(plaintextBuf.toString("utf8"));
        doc.history.push({ action: "DECRYPT", keyId: doc.keyId, actor: userId, at: new Date() });
        await doc.save();

        return {
            protectionId: doc.protectionId,
            evidenceLabel: doc.evidenceLabel,
            sourceEvidenceId: doc.sourceEvidenceId,
            provenance: doc.provenance,
            kemAlgorithm: doc.kemAlgorithm,
            aeadAlgorithm: doc.aeadAlgorithm,
            keyId: doc.keyId,
            integrityVerified: true,
            plaintextPayload,
            protectedAt: doc.protectedAt,
        };
    } catch (err) {
        if (err.statusCode) throw err;
        const authErr = new Error("Evidence integrity or authentication verification failed (tampered ciphertext or invalid key).");
        authErr.statusCode = 400;
        throw authErr;
    } finally {
        if (secretKey && typeof secretKey.fill === "function") secretKey.fill(0);
        if (sharedSecret && typeof sharedSecret.fill === "function") sharedSecret.fill(0);
        if (kek) kek.fill(0);
        if (dek) dek.fill(0);
    }
}

async function rotateProtectedEvidenceKey(investigation, userId, protectionId) {
    const decrypted = await decryptProtectedEvidence(investigation, userId, protectionId);
    const activeKey = await QuantumKeyRecord.findOne({ user: userId, purpose: "ML-KEM", status: "ACTIVE" }).sort({ createdAt: -1 });
    if (!activeKey) {
        const err = new Error("No active ML-KEM key available for rotation.");
        err.statusCode = 400;
        throw err;
    }
    const existingDoc = await QuantumProtectedEvidence.findOne({ investigationId: investigation._id, protectionId });
    const rotated = await protectInvestigationEvidence(investigation, userId, {
        evidenceLabel: decrypted.evidenceLabel,
        evidencePayload: decrypted.plaintextPayload,
        sourceEvidenceId: decrypted.sourceEvidenceId,
        provenance: decrypted.provenance,
        keyId: activeKey.keyId,
    });
    // Preserve lineage note on new record and remove superseded wrapper only after new one succeeds
    await QuantumProtectedEvidence.updateOne(
        { protectionId: rotated.protectionId },
        {
            $set: {
                history: [
                    ...(existingDoc?.history || []),
                    { action: "KEY_ROTATE", keyId: activeKey.keyId, actor: userId, at: new Date() },
                ],
            },
        }
    );
    await QuantumProtectedEvidence.deleteOne({ protectionId });
    const updated = await QuantumProtectedEvidence.findOne({ protectionId: rotated.protectionId }).lean();
    return formatProtectedEvidenceMetadata(updated);
}

function formatProtectedEvidenceMetadata(doc) {
    if (!doc) return null;
    const obj = typeof doc.toObject === "function" ? doc.toObject() : doc;
    return {
        protectionId: obj.protectionId,
        evidenceLabel: obj.evidenceLabel,
        sourceEvidenceId: obj.sourceEvidenceId || null,
        provenance: obj.provenance || null,
        kemAlgorithm: obj.kemAlgorithm,
        aeadAlgorithm: obj.aeadAlgorithm,
        keyId: obj.keyId,
        protectedAt: obj.protectedAt,
        history: obj.history || [],
    };
}

async function listProtectedEvidence(investigationId) {
    const docs = await QuantumProtectedEvidence.find({ investigationId }).sort({ protectedAt: -1 }).lean();
    return docs.map(formatProtectedEvidenceMetadata);
}

module.exports = {
    ML_KEM_PARAMS,
    generateMlKemKeyPair,
    listUserMlKemKeys,
    protectInvestigationEvidence,
    decryptProtectedEvidence,
    rotateProtectedEvidenceKey,
    listProtectedEvidence,
};
