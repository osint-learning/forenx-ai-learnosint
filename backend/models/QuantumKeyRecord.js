const mongoose = require("mongoose");

const quantumKeyRecordSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },
        keyId: {
            type: String,
            required: true,
            unique: true,
            trim: true,
        },
        purpose: {
            type: String,
            enum: ["ML-DSA", "ML-KEM"],
            required: true,
        },
        algorithm: {
            type: String,
            enum: ["ML-DSA-44", "ML-DSA-65", "ML-DSA-87", "ML-KEM-512", "ML-KEM-768", "ML-KEM-1024"],
            required: true,
        },
        standard: {
            type: String,
            required: true,
        },
        status: {
            type: String,
            enum: ["ACTIVE", "ROTATED", "REVOKED"],
            default: "ACTIVE",
        },
        publicKeyB64: {
            type: String,
            required: true,
        },
        publicKeyFingerprint: {
            type: String,
            required: true,
        },
        rotatedFromKeyId: {
            type: String,
            default: null,
        },
        encryptedPrivateKey: {
            type: {
                version: { type: String, default: "aes-256-gcm-hkdf-v1" },
                kdfSaltB64: { type: String, required: true },
                ivB64: { type: String, required: true },
                authTagB64: { type: String, required: true },
                ciphertextB64: { type: String, required: true },
            },
            required: true,
            select: false,
        },
    },
    { timestamps: true }
);

quantumKeyRecordSchema.index({ user: 1, purpose: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model("QuantumKeyRecord", quantumKeyRecordSchema);
