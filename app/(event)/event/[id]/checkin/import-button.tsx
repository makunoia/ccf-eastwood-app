"use client"

import { useRouter } from "next/navigation"
import { ImportWizard } from "@/components/import/import-wizard"
import { SESSION_ATTENDANCE_FIELDS } from "@/lib/import/field-definitions"
import { checkOneTimeAttendanceDuplicates, importOneTimeAttendance } from "./import-actions"

export function ImportAttendanceWizard({ eventId, open, onOpenChange }: { eventId: string; open: boolean; onOpenChange: (open: boolean) => void }) {
  const router = useRouter()
  return <ImportWizard
      config={{ entity: "session-attendance", fields: SESSION_ATTENDANCE_FIELDS.filter((field) => ["firstName", "lastName", "mobileNumber", "email"].includes(field.key)), onSuccess: () => router.refresh() }}
      open={open}
      onOpenChange={onOpenChange}
      onCheckDuplicates={(rows) => checkOneTimeAttendanceDuplicates(eventId, rows)}
      onImport={(rows) => importOneTimeAttendance(eventId, rows)}
    />
}
