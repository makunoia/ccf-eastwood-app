"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog"
import { rejectPendingCatchMechGuest } from "./matching-actions"
import type { StatusListRow } from "./[status]/status-list-client"

export function CatchMechRejectButton({ eventId, row }: { eventId: string; row: StatusListRow }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [pending, setPending] = useState(false)
  async function reject() {
    setPending(true)
    try {
      const result = await rejectPendingCatchMechGuest(eventId, row.registrantId, row.breakoutGroupId, row.requestId)
      if (!result.success) { toast.error(result.error); return }
      toast.success("Guest moved to Rejected")
      setOpen(false)
      router.refresh()
    } catch {
      toast.error("Could not reject this guest. Please try again.")
    } finally { setPending(false) }
  }
  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild><Button variant="outline" size="sm">Reject<span className="sr-only"> {row.name}</span></Button></AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>Reject {row.name}?</AlertDialogTitle><AlertDialogDescription>This moves the guest to Rejected in Catch Mech. You can undo this decision later.</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel><AlertDialogAction disabled={pending} onClick={(event) => { event.preventDefault(); void reject() }}>{pending ? "Rejecting…" : "Reject guest"}</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
