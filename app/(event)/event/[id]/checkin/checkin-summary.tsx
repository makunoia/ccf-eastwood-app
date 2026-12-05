import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card"
import type { CheckinStats } from "@/lib/checkin-stats"
import { plural } from "@/lib/format/plural"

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
    <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <section aria-labelledby="attendance-heading" className="min-w-0">
        <Card className="h-full gap-5 py-5">
          <CardHeader className="px-5">
            <h2 id="attendance-heading" className="text-base font-semibold">Attendance</h2>
          </CardHeader>
          <CardContent className="px-5">
            <dl className="grid grid-cols-2 items-baseline gap-x-6 gap-y-4 sm:grid-cols-[1.2fr_1fr_1fr]">
              <div className="col-span-2 space-y-1 sm:col-span-1">
                <dt className="text-sm text-muted-foreground">Checked in</dt>
                <dd className="text-3xl font-semibold tracking-tight tabular-nums">{stats.totalCount.toLocaleString()}</dd>
              </div>
              {[
                { label: "Participants", value: stats.participantCount },
                { label: "Volunteers", value: stats.volunteersPresent },
              ].map(({ label, value }) => (
                <div key={label} className="space-y-1">
                  <dt className="text-sm text-muted-foreground">{label}</dt>
                  <dd className="text-xl font-semibold tabular-nums">{value.toLocaleString()}</dd>
                </div>
              ))}
            </dl>
            {stats.menCount + stats.womenCount > 0 && (
              <p className="mt-3 text-xs text-muted-foreground">
                {plural(stats.menCount, "man", "men")} · {plural(stats.womenCount, "woman", "women")}
              </p>
            )}
          </CardContent>
          <CardFooter className="mt-auto flex-col items-stretch gap-3 border-t px-5 [.border-t]:pt-4">
            <h3 id="attendance-subsets-heading" className="text-xs text-muted-foreground">Included in attendance</h3>
            <dl aria-labelledby="attendance-subsets-heading" className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              {[
                { label: "Walk-ins", value: walkInsPresent },
                { label: "New guests", value: stats.newCount },
              ].map(({ label, value }) => (
                <div key={label} className="flex items-baseline justify-between gap-3">
                  <dt className="text-sm">{label}</dt>
                  <dd className="text-lg font-semibold tabular-nums">{value.toLocaleString()}</dd>
                </div>
              ))}
            </dl>
          </CardFooter>
        </Card>
      </section>

      <section aria-labelledby="pre-registration-heading" className="min-w-0">
        <Card className="h-full gap-5 py-5">
          <CardHeader className="px-5">
            <h2 id="pre-registration-heading" className="text-base font-semibold">Pre-registration</h2>
            <p className="text-xs text-muted-foreground">Registered before arrival. Excludes walk-ins.</p>
          </CardHeader>
          <CardContent className="px-5">
            <dl className="space-y-4">
              <div className="flex items-baseline justify-between gap-3 border-b pb-4">
                <dt className="text-sm text-muted-foreground">Registered</dt>
                <dd className="text-xl font-semibold tabular-nums">{preRegistered.toLocaleString()}</dd>
              </div>
              {[
                { label: "Checked in", value: preRegisteredPresent },
                { label: "Not checked in", value: preRegistered - preRegisteredPresent },
              ].map(({ label, value }) => (
                <div key={label} className="flex items-baseline justify-between gap-3">
                  <dt className="text-sm text-muted-foreground">{label}</dt>
                  <dd className="text-xl font-semibold tabular-nums">{value.toLocaleString()}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
      </section>
    </div>
  )
}
