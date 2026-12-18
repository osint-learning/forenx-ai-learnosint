const mongoose = require("mongoose");

const quantumSignatureRecordSchema = new mongoose.Schema(
    {
        investigationId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Investigation",
            required: true,
            index: true,
        },
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },
        signatureId: {
            type: String,
            required: true,
            unique: true,
            trim: true,
        },
        artifactType: {
            type: String,
            enum: ["investigation_report", "evidence_manifest", "quantum_security_report", "json_export", "pdf_report"],
            required: true,
        },
        algorithm: {
            type: String,
            enum: ["ML-DSA-44", "ML-DSA-65", "ML-DSA-87"],
            required: true,
        },
        keyId: {
            type: String,
            required: true,
        },
        publicKeyB64: {
            type: String,
            required: true,
        },
        objectHashSha256: {
            type: String,
            required: true,
        },
        canonicalPayload: {
            type: String,
            required: true,
        },
        signatureB64: {
            type: String,
            required: true,
        },
        signedAt: {
            type: Date,
            default: Date.now,
        },
        lastVerifiedAt: {
            type: Date,
            default: null,
        },
        lastVerificationValid: {
            type: Boolean,
            default: null,
        },
        disclaimer: {
            type: String,
            default: "A valid ML-DSA signature proves integrity and authenticity relative to the signing key; it does not prove the factual truth of underlying OSINT evidence.",
        },
    },
    { timestamps: true }
);

quantumSignatureRecordSchema.index({ investigationId: 1, createdAt: -1 });

module.exports = mongoose.model("QuantumSignatureRecord", quantumSignatureRecordSchema);
