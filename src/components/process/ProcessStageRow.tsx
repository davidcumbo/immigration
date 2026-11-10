import React from "react";
import { CheckCircle } from "lucide-react";
import { motion } from "motion/react";
import { cn } from "../../lib/utils";
import type { VisaProcessStage } from "../../lib/visaProcessStages";

export type StageStatus = "completed" | "current" | "upcoming";

type Props = {
  stage: VisaProcessStage;
  stepNumber: number;
  status: StageStatus;
  icon: React.ComponentType<{ size?: number }>;
  title: string;
  description: string;
  youAreHereLabel: string;
  stepLabel: string;
  markLabel: string;
  checklistLabel: string;
  specialistsLabel: string;
  /** Keep existing actions available on every stage; only tone/emphasis changes. */
  showMark: boolean;
  saving: boolean;
  motionIndex: number;
  compact?: boolean;
  onChecklist: () => void;
  onSpecialists: () => void;
  onMark: () => void;
};

export function ProcessStageRow({
  stage,
  stepNumber,
  status,
  icon: Icon,
  title,
  description,
  youAreHereLabel,
  stepLabel,
  markLabel,
  checklistLabel,
  specialistsLabel,
  showMark,
  saving,
  motionIndex,
  compact = false,
  onChecklist,
  onSpecialists,
  onMark,
}: Props) {
  return (
    <motion.div
      key={stage.id}
      initial={{ opacity: 0, x: -20 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ delay: motionIndex * 0.04 }}
      className={cn("relative flex flex-row gap-4 sm:gap-8", compact && "mt-3")}
    >
      <div
        className={cn(
          "z-10 flex shrink-0 items-center justify-center rounded-full border",
          compact ? "h-10 w-10" : "h-16 w-16",
          status === "completed"
            ? "border-cta bg-cta text-cta-foreground"
            : status === "current"
              ? "border-accent/20 bg-accent/10 text-accent"
              : "border-border bg-surface-2 text-muted-foreground",
        )}
      >
        <Icon size={compact ? 18 : 28} />
      </div>

      <div
        className={cn(
          "flex-1 rounded-sm border transition-all",
          compact ? "p-4" : "p-6 sm:p-8",
          status === "current" ? "border-accent bg-surface-2" : "border-border bg-surface",
        )}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-foreground">
              {stepLabel} {stepNumber}
            </span>
            {status === "completed" ? <CheckCircle size={16} className="text-accent" /> : null}
          </div>
          {status === "current" ? (
            <span className="animate-pulse rounded-sm border border-accent/20 bg-accent/10 px-3 py-1 text-sm font-bold text-accent">
              {youAreHereLabel}
            </span>
          ) : null}
        </div>
        <h3 className={cn("font-bold", compact ? "mb-1 text-lg" : "mb-2 text-2xl")}>{title}</h3>
        <p className={cn("text-muted-foreground leading-relaxed", compact ? "mb-3 text-sm" : "mb-6")}>
          {description}
        </p>
        <div className="flex flex-wrap gap-3">
          <button
            type="button"
            onClick={onChecklist}
            className={cn(
              "rounded-sm border border-border bg-surface-2 px-5 py-2 text-xs font-bold transition-colors hover:bg-border",
              status === "current" && "border-accent/40",
            )}
          >
            {checklistLabel}
          </button>
          <button
            type="button"
            onClick={onSpecialists}
            className="rounded-sm border border-border bg-surface-2 px-5 py-2 text-xs font-bold transition-colors hover:bg-border"
          >
            {specialistsLabel}
          </button>
          {showMark ? (
            <button
              type="button"
              onClick={onMark}
              disabled={saving}
              className="rounded-sm border border-dashed border-border bg-transparent px-5 py-2 text-xs font-bold text-muted-foreground transition-colors hover:border-accent/40 hover:text-foreground disabled:opacity-50"
            >
              {markLabel}
            </button>
          ) : null}
        </div>
      </div>
    </motion.div>
  );
}
