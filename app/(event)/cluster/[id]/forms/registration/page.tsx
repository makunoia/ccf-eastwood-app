import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { IconArrowLeft } from "@tabler/icons-react"
import { db } from "@/lib/db"
import {
  getClusterFormConfigs,
  getClusterFormSuccessMessages,
} from "@/lib/forms/context-config-server"
import { clusterRegisterPath } from "@/lib/public-routes"
import { PageHeader } from "@/components/page-header"
import { EventFormBuilder } from "@/components/forms/event-form-builder"
import { clusterFormPrerequisites } from "@/lib/forms/form-prerequisites-server"
import {
  clusterNotApplicableToggles,
  clusterOffersBreakoutStep,
} from "@/lib/forms/cluster-sections"
import { SettingCard } from "@/components/ui/setting-card"
import { formatOccurrenceDate } from "@/lib/format/occurrence"
import { ClusterFormSettings } from "../cluster-form-settings"

export const metadata: Metadata = {
  title: "Registration Form",
}

export default async function ClusterRegistrationFormPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const cluster = await db.eventCluster.findUnique({
    where: { id },
    select: {
      id: true,
      name: true,
      kind: true,
      publicToken: true,
      isOpen: true,
      sessionRegistrationEnabled: true,
      events: { select: { event: { select: { id: true, name: true, type: true } }, occurrence: { select: { date: true } } } },
      registrationStart: true,
      registrationEnd: true,
      logoUrl: true,
      themeColorPrimary: true,
      registrationPageTitle: true,
      registrationPageDescription: true,
      registrationPageBannerUrl: true,
    },
  })
  if (!cluster) notFound()

  const [configs, successMessages, prerequisites] = await Promise.all([
    getClusterFormConfigs(id),
    getClusterFormSuccessMessages(id),
    clusterFormPrerequisites(id, cluster.kind),
  ])

  const offersBreakout = clusterOffersBreakoutStep(cluster.kind)

  return (
    <div className="flex flex-1 flex-col gap-6 p-6">
      <div className="flex flex-col gap-2">
        <Link
          href={`/cluster/${id}/forms`}
          className="flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <IconArrowLeft className="size-4" />
          Forms
        </Link>
        <PageHeader
          title="Registration Form"
          description="The shared public form every event in this cluster uses"
        />
      </div>

      <ClusterFormSettings
        clusterId={id}
        clusterName={cluster.name}
        publicPath={clusterRegisterPath(cluster.publicToken)}
        initialIsOpen={cluster.isOpen}
        initialRegistrationStart={cluster.registrationStart?.toISOString() ?? null}
        initialRegistrationEnd={cluster.registrationEnd?.toISOString() ?? null}
        initialPage={{
          registrationPageTitle: cluster.registrationPageTitle ?? "",
          registrationPageDescription: cluster.registrationPageDescription ?? "",
          registrationPageBannerUrl: cluster.registrationPageBannerUrl ?? "",
          logoUrl: cluster.logoUrl ?? "",
          themeColorPrimary: cluster.themeColorPrimary ?? "",
        }}
      />

      <SettingCard className="max-w-2xl" title="Registering for" description="Registrations cover the selected events. For recurring events, they also cover the linked session. Attendance is recorded separately at check-in.">
        <div className="space-y-1 text-sm font-medium">{cluster.events.map((e) => <p key={e.event.id}>{e.event.name}{e.event.type === "Recurring" ? ` · ${e.occurrence ? formatOccurrenceDate(e.occurrence.date) : "No session linked"}` : " · Whole event"}</p>)}</div>
      </SettingCard>
      <EventFormBuilder
        clusterId={id}
        initial={configs}
        contexts={["Register"]}
        heading="Registration form"
        blurb={
          offersBreakout
            ? "What the public form asks for. Name, mobile number, and email are always collected. Breakout picking offers this day's own breakout groups; payment and household capture aren't available on the shared form."
            : "What the public form asks for. Name, mobile number, and email are always collected; payment, breakout picking, and household capture aren't available on the shared form."
        }
        notApplicable={clusterNotApplicableToggles(cluster.kind)}
        prerequisites={prerequisites}
        successMessages={successMessages}
        eventName={cluster.name}
      />
    </div>
  )
}
