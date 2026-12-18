const crypto = require("crypto");

function getMasterSecretBuffer() {
    const raw = process.env.QUANTUM_KEY_MASTER_SECRET || process.env.JWT_SECRET;
    if (!raw && process.env.NODE_ENV === "production") {
        throw new Error("QUANTUM_KEY_MASTER_SECRET or JWT_SECRET must be configured in production.");
    }
    return Buffer.from(raw || "forenx-dev-only-ephemeral-quantum-vault-secret", "utf8");
}

function deriveVaultKey(saltBuf, userId, keyId, algorithm) {
    const master = getMasterSecretBuffer();
    const info = Buffer.from(`ForenX-QuantumKeyVault-v1:${userId}:${keyId}:${algorithm}`, "utf8");
    return Buffer.from(crypto.hkdfSync("sha256", master, saltBuf, info, 32));
}

function encryptPrivateKey(secretKeyBytes, { userId, keyId, algorithm }) {
    const kdfSalt = crypto.randomBytes(16);
    const iv = crypto.randomBytes(12);
    const aad = Buffer.from(`${userId}:${keyId}:${algorithm}`, "utf8");
    const wrappingKey = deriveVaultKey(kdfSalt, userId, keyId, algorithm);
    try {
        const cipher = crypto.createCipheriv("aes-256-gcm", wrappingKey, iv);
        cipher.setAAD(aad);
        const ciphertext = Buffer.concat([cipher.update(Buffer.from(secretKeyBytes)), cipher.final()]);
        const authTag = cipher.getAuthTag();
        return {
            version: "aes-256-gcm-hkdf-v1",
            kdfSaltB64: kdfSalt.toString("base64"),
            ivB64: iv.toString("base64"),
            authTagB64: authTag.toString("base64"),
            ciphertextB64: ciphertext.toString("base64"),
        };
    } finally {
        wrappingKey.fill(0);
    }
}

function decryptPrivateKey(encryptedPrivateKey, { userId, keyId, algorithm }) {
    const kdfSalt = Buffer.from(encryptedPrivateKey.kdfSaltB64, "base64");
    const iv = Buffer.from(encryptedPrivateKey.ivB64, "base64");
    const authTag = Buffer.from(encryptedPrivateKey.authTagB64, "base64");
    const ciphertext = Buffer.from(encryptedPrivateKey.ciphertextB64, "base64");
    const aad = Buffer.from(`${userId}:${keyId}:${algorithm}`, "utf8");
    const wrappingKey = deriveVaultKey(kdfSalt, userId, keyId, algorithm);
    try {
        const decipher = crypto.createDecipheriv("aes-256-gcm", wrappingKey, iv);
        decipher.setAAD(aad);
        decipher.setAuthTag(authTag);
        const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
        return new Uint8Array(plaintext);
    } finally {
        wrappingKey.fill(0);
    }
}

function sanitizeKeyRecord(doc) {
    if (!doc) return null;
    const obj = typeof doc.toObject === "function" ? doc.toObject() : { ...doc };
    delete obj.encryptedPrivateKey;
    return {
        keyId: obj.keyId,
        purpose: obj.purpose,
        algorithm: obj.algorithm,
        standard: obj.standard,
        status: obj.status,
        publicKeyB64: obj.publicKeyB64,
        publicKeyFingerprint: obj.publicKeyFingerprint,
        rotatedFromKeyId: obj.rotatedFromKeyId || null,
        createdAt: obj.createdAt || null,
    };
}

module.exports = {
    encryptPrivateKey,
    decryptPrivateKey,
    sanitizeKeyRecord,
};
