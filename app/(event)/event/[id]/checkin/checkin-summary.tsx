import { UserCheck, UserPlus, Users } from "lucide-react"
import { StatCard } from "@/components/session-stat-card"
import type { CheckinStats } from "@/lib/checkin-stats"
import { cn } from "@/lib/utils"

const attachedCardsClassName = "grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border [&>div]:rounded-none [&>div]:border-0 [&>div]:bg-card [&>div]:px-3 sm:[&>div]:px-5 max-[360px]:[&>div>div>span]:hidden [&>div:first-child]:col-span-2 xl:[&>div:first-child]:col-span-1"

type CheckinSummaryProps = {
  stats: Pick<CheckinStats, "totalCount" | "participantCount" | "volunteersPresent" | "newCount" | "menCount" | "womenCount">
  walkInsPresent: number
  preRegistered: number
  preRegisteredPresent: number
}

export function CheckinSummary({
  stats,
  walkInsPresent,
  preRegistered,
  preRegisteredPresent,
}: CheckinSummaryProps) {
  return (
    <div className="space-y-6">
      <section aria-labelledby="attendance-heading" className="space-y-3">
        <div>
          <h2 id="attendance-heading" className="text-base font-semibold">Attendance</h2>
          <p className="text-sm text-muted-foreground">All checked-in people</p>
        </div>
        {/* Each metric keeps its own card surface. One-pixel gutters make shared
            edges, and the group's outline clips only the outside corners. */}
        <div className={cn(attachedCardsClassName, "xl:grid-cols-5")}>
          <StatCard
            label="Checked in"
            value={stats.totalCount.toLocaleString()}
            icon={<UserCheck className="size-4" />}
            genderBar={{ men: stats.menCount, women: stats.womenCount }}
          />
          <StatCard
            label="Participants"
            value={stats.participantCount.toLocaleString()}
            icon={<Users className="size-4" />}
          />
          <StatCard
            label="Volunteers"
            value={stats.volunteersPresent.toLocaleString()}
            icon={<UserCheck className="size-4" />}
          />
          <StatCard
            label="New guests"
            value={stats.newCount.toLocaleString()}
            caption="Included in total"
            icon={<UserPlus className="size-4" />}
          />
          <StatCard
            label="Walk-ins"
            value={walkInsPresent.toLocaleString()}
            caption="Included in total"
            icon={<UserPlus className="size-4" />}
          />
        </div>
      </section>

      <section aria-labelledby="pre-registration-heading" className="space-y-3">
        <div>
          <h2 id="pre-registration-heading" className="text-base font-semibold">Pre-registration</h2>
          <p className="text-sm text-muted-foreground">Registered before arrival. Excludes walk-ins.</p>
        </div>
        <div className={cn(attachedCardsClassName, "xl:grid-cols-3")}>
          <StatCard
            label="Registered"
            value={preRegistered.toLocaleString()}
            icon={<Users className="size-4" />}
          />
          <StatCard
            label="Checked in"
            value={preRegisteredPresent.toLocaleString()}
            icon={<UserCheck className="size-4" />}
          />
          <StatCard
            label="Awaiting"
            value={(preRegistered - preRegisteredPresent).toLocaleString()}
            caption="Not checked in"
            icon={<Users className="size-4" />}
          />
        </div>
      </section>
    </div>
  )
}
