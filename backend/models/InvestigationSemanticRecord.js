const mongoose = require("mongoose");

const investigationSemanticRecordSchema = new mongoose.Schema(
    {
        investigationId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Investigation",
            required: true,
        },
        userId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        recordId: {
            type: String,
            required: true,
            trim: true,
        },
        recordType: {
            type: String,
            required: true,
            trim: true,
        },
        title: {
            type: String,
            required: true,
            trim: true,
            maxlength: 300,
        },
        searchableContent: {
            type: String,
            required: true,
            maxlength: 3000,
        },
        entities: {
            type: [String],
            default: [],
        },
        metadata: {
            type: mongoose.Schema.Types.Mixed,
            default: {},
        },
        embedding: {
            type: [Number],
            default: null,
        },
        embeddingModel: {
            type: String,
            default: null,
        },
        embeddingDimensions: {
            type: Number,
            default: null,
        },
        contentHash: {
            type: String,
            required: true,
        },
        sourceUpdatedAt: {
            type: Date,
            default: null,
        },
        indexedAt: {
            type: Date,
            default: Date.now,
        },
        provenance: {
            type: mongoose.Schema.Types.Mixed,
            default: null,
        },
    },
    {
        timestamps: true,
    }
);

// Unique compound index preventing duplicate records per investigation
investigationSemanticRecordSchema.index({ investigationId: 1, recordId: 1 }, { unique: true });
// Efficient filtering by investigation, record type, and recency
investigationSemanticRecordSchema.index({ investigationId: 1, recordType: 1 });
investigationSemanticRecordSchema.index({ investigationId: 1, indexedAt: -1 });

const InvestigationSemanticRecord = mongoose.model(
    "InvestigationSemanticRecord",
    investigationSemanticRecordSchema
);

module.exports = InvestigationSemanticRecord;
