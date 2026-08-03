"use client";

import { Button } from "@/components/ui/button";
import { Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

const toneCls: Record<string, string> = {
  default: "border-white/10 text-zinc-500 hover:text-white hover:bg-white/5",
  info: "border-blue-500/20 text-blue-400/70 hover:text-blue-300 hover:bg-blue-500/10",
  warn: "border-amber-500/20 text-amber-500/60 hover:text-amber-400 hover:bg-amber-500/10",
  danger: "border-transparent text-zinc-700 hover:text-red-400 hover:bg-red-500/10",
};

/**
 * Tek ikonlu aksiyon butonu — her zaman tooltip ile birlikte gelir.
 * "Ne işe yarıyor bilmiyorum" sorununu ortadan kaldırmak için tasarlandı.
 */
export function IconActionButton({
  icon: Icon,
  label,
  onClick,
  disabled,
  loading,
  tone = "default",
  className,
  testId,
}: {
  icon: React.ComponentType<{ className?: string; strokeWidth?: number }>;
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  loading?: boolean;
  tone?: "default" | "info" | "warn" | "danger";
  className?: string;
  testId?: string;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            onClick={onClick}
            disabled={disabled}
            data-testid={testId}
            className={cn("h-8 w-8 p-0", toneCls[tone], className)}
          />
        }
      >
        {loading ? (
          <Loader2 className="h-3 w-3 animate-spin" />
        ) : (
          <Icon className="h-3 w-3" strokeWidth={1.5} />
        )}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}
