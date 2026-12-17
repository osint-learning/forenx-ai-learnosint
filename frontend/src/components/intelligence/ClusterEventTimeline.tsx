import React from "react";
import { Clock, AlertCircle } from "lucide-react";
import type { EventGrouping } from "../../types/entityClustering";

interface Props {
    relatedEventClusters: EventGrouping[];
    unscheduledGroup: EventGrouping | null;
    timeWindowMinutes: number;
}

export const ClusterEventTimeline: React.FC<Props> = ({
    relatedEventClusters,
    unscheduledGroup,
    timeWindowMinutes,
}) => {
    const hasScheduled = relatedEventClusters.length > 0;
    const hasUnscheduled = Boolean(unscheduledGroup && unscheduledGroup.events.length > 0);

    if (!hasScheduled && !hasUnscheduled) {
        return (
            <div className="rounded-xl border border-white/10 bg-black/30 p-3 text-[11px] text-slate-400">
                No investigation events are linked to this cluster&apos;s entity anchors.
            </div>
        );
    }

    return (
        <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400">
                <span className="inline-flex items-center gap-1 text-[#7efeff] font-semibold">
                    <Clock className="w-3.5 h-3.5" />
                    Event Clustering ({timeWindowMinutes}-minute anchor window)
                </span>
                <span>Chronological grouping requires shared entity/evidence anchors; proximity alone does not imply causality.</span>
            </div>

            {relatedEventClusters.map((group) => (
                <div key={group.eventClusterId} className="rounded-xl border border-cyan-500/25 bg-cyan-950/15 p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[11px] font-bold text-white">{group.neutralLabel}</div>
                        <span className="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 text-[9px] font-bold">
                            Scheduled • {group.eventCount} event(s)
                        </span>
                    </div>
                    {group.windowStart && (
                        <div className="text-[10px] text-slate-400">
                            Window: {new Date(group.windowStart).toLocaleString()} → {group.windowEnd ? new Date(group.windowEnd).toLocaleString() : ""}
                        </div>
                    )}
                    <div className="space-y-1.5">
                        {group.events.map((ev) => (
                            <div key={ev.id} className="rounded-lg border border-white/10 bg-black/35 p-2 text-[10px] space-y-0.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span className="font-semibold text-slate-100">{ev.title}</span>
                                    <span className="px-1.5 py-0.5 rounded bg-white/10 text-slate-300 text-[9px]">
                                        {ev.timestampKind}
                                    </span>
                                </div>
                                <div className="text-slate-400">{ev.description}</div>
                                <div className="text-slate-500">
                                    {ev.timestamp ? new Date(ev.timestamp).toLocaleString() : "Timestamp unavailable"} • Source: {ev.sourceModule}
                                    {ev.relatedEntity ? ` • Anchor: ${ev.relatedEntity}` : ""}
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            ))}

            {hasUnscheduled && unscheduledGroup && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-950/15 p-3 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-200">
                            <AlertCircle className="w-3.5 h-3.5" />
                            {unscheduledGroup.neutralLabel}
                        </span>
                        <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold">
                            Unscheduled • {unscheduledGroup.eventCount} event(s)
                        </span>
                    </div>
                    {unscheduledGroup.note && (
                        <div className="text-[10px] text-amber-200/80">{unscheduledGroup.note}</div>
                    )}
                    <div className="space-y-1">
                        {unscheduledGroup.events.map((ev) => (
                            <div key={ev.id} className="rounded border border-white/10 bg-black/30 p-2 text-[10px]">
                                <div className="font-semibold text-slate-200">{ev.title}</div>
                                <div className="text-slate-400">{ev.sourceModule} • Timestamp unavailable</div>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
};
