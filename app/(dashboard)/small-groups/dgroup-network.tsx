"use client"

import dynamic from "next/dynamic"
import type { NetworkGroup } from "@/lib/small-groups/network"

const NetworkCanvas = dynamic(() => import("./dgroup-network-canvas"), {
  ssr: false,
  loading: () => <div className="grid min-h-[560px] place-items-center rounded-md bg-muted text-sm text-muted-foreground" role="status">Loading DGroup network…</div>,
})

export function DGroupNetwork({ groups }: { groups: NetworkGroup[] }) {
  return <NetworkCanvas groups={groups} />
}
