const { stableId } = require("../../investigation/correlation/entityNormalizer");
const { buildInvestigationTimeline } = require("../../investigation/investigationTimelineService");

const DEFAULT_EVENT_WINDOW_MINUTES = 15;

function getEventAnchors(ev = {}) {
    const anchors = new Set();
    if (ev.relatedEntity) anchors.add(`entity:${String(ev.relatedEntity).trim().toLowerCase()}`);
    if (ev.relatedFindingId) anchors.add(`finding:${String(ev.relatedFindingId).trim().toLowerCase()}`);
    if (ev.evidenceId) anchors.add(`evidence:${String(ev.evidenceId).trim().toLowerCase()}`);
    if (ev.evidenceRef) anchors.add(`evref:${String(ev.evidenceRef).trim().toLowerCase()}`);
    return Array.from(anchors);
}

/**
 * Group investigation events into temporal clusters within a configurable time
 * window ONLY when they share meaningful entity/finding/evidence anchors.
 * Events with missing or invalid timestamps are placed in an explicit Unscheduled group.
 */
function clusterInvestigationEvents(investigation = {}, options = {}) {
    const windowMinutes = Math.max(1, Number(options.timeWindowMinutes) || DEFAULT_EVENT_WINDOW_MINUTES);
    const windowMs = windowMinutes * 60 * 1000;

    const timeline = Array.isArray(options.events)
        ? { events: options.events }
        : buildInvestigationTimeline(investigation, {});

    const allEvents = Array.isArray(timeline.events) ? timeline.events : [];
    const scheduled = [];
    const unscheduled = [];

    for (const ev of allEvents) {
        const ms = ev.timestampMs !== undefined && ev.timestampMs !== null
            ? Number(ev.timestampMs)
            : (ev.timestamp ? Date.parse(ev.timestamp) : NaN);
        const validTs = Boolean(ev.timestampAvailable !== false && Number.isFinite(ms));

        const normalizedEv = {
            ...ev,
            timestampMs: validTs ? ms : null,
            timestampAvailable: validTs,
            timestampKind: ev.timestampKind || "Processing / Recorded",
            anchors: getEventAnchors(ev),
        };

        if (validTs) scheduled.push(normalizedEv);
        else unscheduled.push(normalizedEv);
    }

    // Chronological ordering
    scheduled.sort((a, b) => a.timestampMs - b.timestampMs || String(a.id).localeCompare(String(b.id)));

    const clusters = [];
    for (const ev of scheduled) {
        const evAnchorSet = new Set(ev.anchors);
        let matchedCluster = null;

        // Only merge into an existing cluster if within window AND sharing at least 1 anchor
        for (let i = clusters.length - 1; i >= 0; i--) {
            const clu = clusters[i];
            if (ev.timestampMs - clu.windowEndMs > windowMs) break;
            const shared = clu.sharedAnchors.filter((a) => evAnchorSet.has(a));
            if (shared.length > 0) {
                matchedCluster = clu;
                break;
            }
        }

        if (matchedCluster) {
            matchedCluster.events.push(ev);
            matchedCluster.windowEndMs = Math.max(matchedCluster.windowEndMs, ev.timestampMs);
            matchedCluster.windowEnd = new Date(matchedCluster.windowEndMs).toISOString();
            matchedCluster.sharedAnchors = Array.from(new Set([...matchedCluster.sharedAnchors, ...ev.anchors]));
            matchedCluster.timestampKinds = Array.from(new Set([...matchedCluster.timestampKinds, ev.timestampKind]));
        } else {
            clusters.push({
                events: [ev],
                windowStartMs: ev.timestampMs,
                windowEndMs: ev.timestampMs,
                windowStart: new Date(ev.timestampMs).toISOString(),
                windowEnd: new Date(ev.timestampMs).toISOString(),
                sharedAnchors: [...ev.anchors],
                timestampKinds: [ev.timestampKind],
            });
        }
    }

    const formattedClusters = clusters.map((c, idx) => {
        const eventIds = c.events.map((e) => e.id).sort();
        const eventClusterId = stableId("evc", `${eventIds.join("|")}:${windowMinutes}`);
        return {
            eventClusterId,
            neutralLabel: `Event Cluster ${String(idx + 1).padStart(3, "0")}`,
            status: "Scheduled",
            timeWindowMinutes: windowMinutes,
            windowStart: c.windowStart,
            windowEnd: c.windowEnd,
            durationMs: Math.max(0, c.windowEndMs - c.windowStartMs),
            eventCount: c.events.length,
            sharedAnchors: c.sharedAnchors,
            timestampKinds: c.timestampKinds,
            events: c.events,
        };
    });

    const unscheduledGroup = unscheduled.length > 0
        ? {
              eventClusterId: stableId("evc", `unscheduled:${unscheduled.map((e) => e.id).sort().join("|")}`),
              neutralLabel: "Event Cluster (Unscheduled)",
              status: "Unscheduled",
              timeWindowMinutes: windowMinutes,
              windowStart: null,
              windowEnd: null,
              durationMs: null,
              eventCount: unscheduled.length,
              sharedAnchors: Array.from(new Set(unscheduled.flatMap((e) => e.anchors))),
              timestampKinds: Array.from(new Set(unscheduled.map((e) => e.timestampKind))),
              events: unscheduled,
              note: "Events lacking reliable or valid timestamps are isolated here rather than placed into fabricated time windows.",
          }
        : null;

    return {
        timeWindowMinutes: windowMinutes,
        totalEvents: allEvents.length,
        scheduledEventCount: scheduled.length,
        unscheduledEventCount: unscheduled.length,
        eventClusters: formattedClusters,
        unscheduledGroup,
    };
}

module.exports = {
    DEFAULT_EVENT_WINDOW_MINUTES,
    getEventAnchors,
    clusterInvestigationEvents,
};
