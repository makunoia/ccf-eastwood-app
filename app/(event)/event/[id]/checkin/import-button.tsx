"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { ImportWizard } from "@/components/import/import-wizard"
import { SESSION_ATTENDANCE_FIELDS } from "@/lib/import/field-definitions"
import { checkOneTimeAttendanceDuplicates, importOneTimeAttendance } from "./import-actions"

export function ImportAttendanceButton({ eventId }: { eventId: string }) {
  const [open, setOpen] = useState(false)
  const router = useRouter()
  return <>
    <Button variant="outline" onClick={() => setOpen(true)}>Import attendance</Button>
    <ImportWizard
      config={{ entity: "session-attendance", fields: SESSION_ATTENDANCE_FIELDS.filter((field) => ["firstName", "lastName", "mobileNumber", "email"].includes(field.key)), onSuccess: () => router.refresh() }}
      open={open}
      onOpenChange={setOpen}
      onCheckDuplicates={(rows) => checkOneTimeAttendanceDuplicates(eventId, rows)}
      onImport={(rows) => importOneTimeAttendance(eventId, rows)}
    />
  </>
}
