const { stableId } = require("../../investigation/correlation/entityNormalizer");

const DEFAULT_MERGE_THRESHOLD = 0.5;
const MAX_CLUSTERS = 50;

/**
 * Deterministic Union-Find with path compression and union by rank.
 */
class DeterministicUnionFind {
    constructor(ids = []) {
        this.parent = new Map();
        this.rank = new Map();
        for (const id of ids) {
            this.parent.set(id, id);
            this.rank.set(id, 0);
        }
    }

    find(x) {
        let root = x;
        while (this.parent.get(root) !== root) {
            root = this.parent.get(root);
        }
        // Iterative path compression (no uncontrolled recursion)
        let cur = x;
        while (cur !== root) {
            const next = this.parent.get(cur);
            this.parent.set(cur, root);
            cur = next;
        }
        return root;
    }

    union(a, b) {
        const ra = this.find(a);
        const rb = this.find(b);
        if (ra === rb) return false;
        const rankA = this.rank.get(ra) || 0;
        const rankB = this.rank.get(rb) || 0;
        if (rankA < rankB) {
            this.parent.set(ra, rb);
        } else if (rankA > rankB) {
            this.parent.set(rb, ra);
        } else {
            // Deterministic tie-breaker by lexicographical root ID
            if (ra < rb) {
                this.parent.set(rb, ra);
                this.rank.set(ra, rankA + 1);
            } else {
                this.parent.set(ra, rb);
                this.rank.set(rb, rankB + 1);
            }
        }
        return true;
    }
}

function buildNeutralClusterLabel(entities = [], index = 1) {
    const pad = String(index).padStart(3, "0");
    const types = new Set(entities.map((e) => e.type));
    if (types.has("MailServer") || types.has("SPF") || types.has("DMARC")) {
        return `Email & DNS Infrastructure Cluster ${pad}`;
    }
    if (types.has("Certificate")) {
        return `Certificate & TLS Cluster ${pad}`;
    }
    if (types.has("IPv4") || types.has("IPv6") || types.has("ASN") || types.has("Port") || types.has("Service")) {
        return `Infrastructure Cluster ${pad}`;
    }
    if (types.has("Finding") || types.has("Vulnerability") || types.has("FileHash") || types.has("ThreatIndicator")) {
        return `Shared Indicator Cluster ${pad}`;
    }
    if (types.has("Domain") || types.has("Subdomain") || types.has("Hostname")) {
        return `Domain Relationship Cluster ${pad}`;
    }
    return `Entity Cluster ${pad}`;
}

/**
 * Hub-Aware Weighted Connected Components clustering using Union-Find.
 * Excludes primary-target hub bridging from merging unrelated sub-groups
 * while preserving all hub relationships for visualization and inspection.
 */
function clusterEntitiesWithUnionFind(entities = [], relationships = [], options = {}) {
    const mergeThreshold = Number.isFinite(Number(options.mergeThreshold))
        ? Number(options.mergeThreshold)
        : DEFAULT_MERGE_THRESHOLD;

    const sortedEntities = [...entities].sort((a, b) => a.id.localeCompare(b.id));
    const entityById = new Map(sortedEntities.map((e) => [e.id, e]));
    const primaryHubIds = new Set(sortedEntities.filter((e) => e.isPrimaryTarget).map((e) => e.id));

    const uf = new DeterministicUnionFind(sortedEntities.map((e) => e.id));
    const excludedHubRelationships = [];
    const weakRelationships = [];
    const mergedRelationships = [];

    const sortedRels = [...relationships].sort((a, b) => a.id.localeCompare(b.id));

    for (const rel of sortedRels) {
        if (!entityById.has(rel.sourceId) || !entityById.has(rel.targetId)) continue;

        const touchesPrimaryHub = primaryHubIds.has(rel.sourceId) || primaryHubIds.has(rel.targetId);
        if (touchesPrimaryHub && sortedEntities.length > 2) {
            excludedHubRelationships.push({
                ...rel,
                exclusionReason: "Primary target hub excluded from transitive merging to prevent unrelated infrastructure collapse (preserved for graph visualization).",
            });
            continue;
        }

        if (rel.classification === "SEMANTIC_SUGGESTION" || rel.weight < mergeThreshold) {
            weakRelationships.push(rel);
            continue;
        }

        uf.union(rel.sourceId, rel.targetId);
        mergedRelationships.push(rel);
    }

    // Group entities by Union-Find root
    const groupsMap = new Map();
    for (const ent of sortedEntities) {
        const root = uf.find(ent.id);
        if (!groupsMap.has(root)) groupsMap.set(root, []);
        groupsMap.get(root).push(ent);
    }

    // Build deterministic cluster objects (sorted by size desc, then canonical member key)
    const rawGroups = Array.from(groupsMap.values())
        .filter((members) => members.length >= 2 || (members.length === 1 && !members[0].isPrimaryTarget && options.includeSingletons))
        .map((members) => {
            const sortedMembers = [...members].sort((a, b) => a.id.localeCompare(b.id));
            const memberIds = sortedMembers.map((m) => m.id);
            const memberSet = new Set(memberIds);
            const canonicalKey = memberIds.join("|");
            const clusterId = stableId("clu", canonicalKey);

            const internalRels = mergedRelationships.filter((r) => memberSet.has(r.sourceId) && memberSet.has(r.targetId));
            const weakLinks = weakRelationships.filter((r) => memberSet.has(r.sourceId) || memberSet.has(r.targetId));
            const hubLinks = excludedHubRelationships.filter((r) => memberSet.has(r.sourceId) || memberSet.has(r.targetId));

            const weaklyConnectedEntityIds = new Set();
            for (const w of weakLinks) {
                if (!memberSet.has(w.sourceId)) weaklyConnectedEntityIds.add(w.sourceId);
                if (!memberSet.has(w.targetId)) weaklyConnectedEntityIds.add(w.targetId);
            }

            return {
                clusterId,
                membershipHash: stableId("mh", canonicalKey),
                members: sortedMembers,
                memberIds,
                relationships: internalRels,
                excludedHubRelationships: hubLinks,
                weakRelationships: weakLinks,
                weaklyConnectedEntities: Array.from(weaklyConnectedEntityIds)
                    .map((id) => entityById.get(id))
                    .filter(Boolean),
            };
        })
        .sort((a, b) => b.members.length - a.members.length || a.clusterId.localeCompare(b.clusterId))
        .slice(0, MAX_CLUSTERS);

    return rawGroups.map((g, idx) => ({
        ...g,
        neutralLabel: buildNeutralClusterLabel(g.members, idx + 1),
        mergeThreshold,
    }));
}

module.exports = {
    DEFAULT_MERGE_THRESHOLD,
    MAX_CLUSTERS,
    DeterministicUnionFind,
    buildNeutralClusterLabel,
    clusterEntitiesWithUnionFind,
};
