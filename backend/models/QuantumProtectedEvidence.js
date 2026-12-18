const mongoose = require("mongoose");

const protectionHistorySchema = new mongoose.Schema(
    {
        action: { type: String, required: true },
        keyId: { type: String, required: true },
        actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
        at: { type: Date, default: Date.now },
    },
    { _id: false }
);

const quantumProtectedEvidenceSchema = new mongoose.Schema(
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
        protectionId: {
            type: String,
            required: true,
            unique: true,
            trim: true,
        },
        evidenceLabel: {
            type: String,
            required: true,
            trim: true,
        },
        sourceEvidenceId: {
            type: String,
            default: null,
        },
        provenance: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
        kemAlgorithm: {
            type: String,
            enum: ["ML-KEM-512", "ML-KEM-768", "ML-KEM-1024"],
            required: true,
        },
        aeadAlgorithm: {
            type: String,
            default: "AES-256-GCM",
        },
        keyId: {
            type: String,
            required: true,
        },
        kemCiphertextB64: { type: String, required: true },
        wrapSaltB64: { type: String, required: true },
        wrappedDekIvB64: { type: String, required: true },
        wrappedDekTagB64: { type: String, required: true },
        wrappedDekCiphertextB64: { type: String, required: true },
        payloadIvB64: { type: String, required: true },
        payloadTagB64: { type: String, required: true },
        payloadCiphertextB64: { type: String, required: true },
        aad: { type: String, required: true },
        protectedAt: {
            type: Date,
            default: Date.now,
        },
        history: {
            type: [protectionHistorySchema],
            default: [],
        },
    },
    { timestamps: true }
);

quantumProtectedEvidenceSchema.index({ investigationId: 1, protectedAt: -1 });

module.exports = mongoose.model("QuantumProtectedEvidence", quantumProtectedEvidenceSchema);
