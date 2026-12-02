"use client"

import { useId, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PersonCombobox } from "@/components/ui/person-combobox"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { MemberSpouseState } from "@/lib/validations/spouse-link"
import { linkDGroupSpouses } from "./spouse-actions"

type Person = { id: string; firstName: string; lastName: string }

export function DGroupSpouseLink({ groupId, member, members, state, canWrite, isLeader = false }: {
  groupId: string
  member: Person
  members: Person[]
  state?: MemberSpouseState
  canWrite: boolean
  isLeader?: boolean
}) {
  const id = useId()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [spouseId, setSpouseId] = useState("")
  const [role, setRole] = useState<"FatherHusband" | "MotherWife" | "">("")
  const [familyName, setFamilyName] = useState(`${member.lastName} Family`)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const name = `${member.firstName} ${member.lastName}`
  const spouse = state?.spouse
  if (spouse) return <p className="text-xs text-muted-foreground">Husband/wife on record: {spouse.memberId
    ? <Link href={`/members/${spouse.memberId}`} className="underline decoration-dashed underline-offset-2">{spouse.firstName} {spouse.lastName}</Link>
    : `${spouse.firstName} ${spouse.lastName}`}</p>
  if (!state) return null
  if (!state.canLink) return <p className="text-xs text-muted-foreground">Review this member&apos;s relationship in <Link href="/families" className="underline decoration-dashed underline-offset-2">Families</Link>.</p>
  if (!canWrite) return <p className="text-xs text-muted-foreground">No husband/wife on record.</p>

  async function save() {
    if (!role) return
    setSaving(true)
    setError("")
    try {
      const result = await linkDGroupSpouses({ groupId, memberId: member.id, spouseId, memberRole: role, familyName })
      if (!result.success) { setError(result.error); return }
      toast.success("Husband/wife relationship linked")
      setOpen(false)
      router.refresh()
    } catch {
      setError("Could not link husband/wife. Please try again.")
    } finally {
      setSaving(false)
    }
  }

  return <div className="space-y-3">
    <Button type="button" variant="outline" size="sm" aria-expanded={open} aria-controls={`${id}-fields`} aria-label={`Link husband/wife for ${name}`} onClick={() => { setOpen(!open); setError("") }} disabled={saving}>
      Link husband/wife
    </Button>
    {open && <section id={`${id}-fields`} aria-label={`Link husband/wife for ${name}`} className="space-y-4 rounded-md border bg-muted/30 p-4">
      <div className="space-y-1">
        <h4 className="text-sm font-medium">Link husband/wife for {name}</h4>
        <p className="max-w-prose text-xs text-muted-foreground">Choose an existing member to link in Family records. {isLeader ? "Both will lead this Couples DGroup. " : ""}DGroup membership stays the same.</p>
      </div>
      <div className="space-y-2">
        <Label htmlFor={`${id}-spouse`}>Husband/wife</Label>
        <PersonCombobox id={`${id}-spouse`} options={members.filter((person) => person.id !== member.id).map((person) => ({ value: person.id, label: `${person.firstName} ${person.lastName}` }))} value={spouseId} onValueChange={setSpouseId} placeholder="Select a member" disabled={saving} />
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor={`${id}-role`}>{member.firstName}&apos;s role</Label>
          <Select value={role} onValueChange={(value) => setRole(value as typeof role)} disabled={saving}>
            <SelectTrigger id={`${id}-role`}><SelectValue placeholder="Choose husband or wife" /></SelectTrigger>
            <SelectContent><SelectItem value="FatherHusband">Husband</SelectItem><SelectItem value="MotherWife">Wife</SelectItem></SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label htmlFor={`${id}-family`}>Family name (if new)</Label>
          <Input id={`${id}-family`} value={familyName} onChange={(event) => setFamilyName(event.target.value)} maxLength={200} disabled={saving} />
        </div>
      </div>
      {role && <p className="text-xs text-muted-foreground">{member.firstName} will be recorded as the {role === "FatherHusband" ? "husband" : "wife"}; the selected member as the {role === "FatherHusband" ? "wife" : "husband"}.</p>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={saving}>Cancel</Button>
        <Button type="button" onClick={save} disabled={saving || !spouseId || !role || !familyName.trim()}>{saving ? "Linking…" : "Save relationship"}</Button>
      </div>
    </section>}
  </div>
}
