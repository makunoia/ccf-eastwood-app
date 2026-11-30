/** Make stored merge reports easier to scan without changing the audit record. */
export function formatMergeLog(description: string): string {
  return description.split("\n").map((line) => {
    if (!line.startsWith("• ")) {
      return line.replace(/^(Merged and deleted duplicate (?:member|guest) ".*?") \([^\n]*?\)( by .*?\.)$/, "$1$2")
        .replace(/^(Merged and deleted duplicate (?:member|guest) ".*?") \([^\n]*?\)(\.)$/, "$1$2")
    }

    return line.replace(/^• (.*?): kept "(.*?)", discarded "(.*?)"$/, (_, field: string, kept: string, discarded: string) => {
      const label = field.replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      const readableLabel = label.charAt(0).toUpperCase() + label.slice(1)
      const formatValue = (value: string) => {
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return value
        const date = new Date(value)
        if (Number.isNaN(date.getTime())) return value
        return `${date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })} at ${date.toISOString().slice(11, 23)} UTC`
      }
      return `• ${readableLabel}: kept "${formatValue(kept)}", discarded "${formatValue(discarded)}"`
    })
  }).join("\n")
}
