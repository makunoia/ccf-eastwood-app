// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from "vitest"
import { act, fireEvent, render } from "@testing-library/react"
import { type ColumnDef } from "@tanstack/react-table"

import { DataTable } from "@/components/ui/data-table"
import { TablePreferencesProvider } from "@/components/tables/table-preferences-provider"

/**
 * `hidePagination` means "show the whole list", not "hide the footer".
 *
 * The regression it pins: the flag hid the footer only. The pagination row
 * model stayed installed at the default `pageSize: 10`, so a session with more
 * than ten breakout groups rendered the first ten with no control left to reach
 * the rest — while the toolbar, counting the *filtered* model, named all of
 * them. The card list beside it maps its data directly, so a narrow window
 * showed every group and a wide one silently dropped the overflow.
 */

vi.mock("@/lib/tables/actions", () => ({
  saveTablePreference: vi.fn(async () => ({ success: true }) as const),
  resetTablePreference: vi.fn(async () => ({ success: true }) as const),
}))

beforeAll(() => {
  window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver
})

type Row = { id: string; name: string }

const columns: ColumnDef<Row>[] = [
  {
    accessorKey: "name",
    header: "Name",
    meta: { label: "Name", width: "name", locked: true },
    cell: ({ row }) => row.original.name,
  },
]

/** Fourteen groups — the shape of a large session's breakouts tab. */
function groups(n: number): Row[] {
  return Array.from({ length: n }, (_, i) => ({ id: `g${i + 1}`, name: `Group ${i + 1}` }))
}

function renderTable(props: Partial<React.ComponentProps<typeof DataTable<Row, unknown>>>) {
  const element = (nextProps: typeof props) => (
    <TablePreferencesProvider initial={{}}>
      <DataTable tableKey="test.groups" columns={columns} {...nextProps} data={nextProps.data ?? groups(14)} />
    </TablePreferencesProvider>
  )
  const view = render(element(props))
  return { ...view, update: (changes: typeof props) => view.rerender(element({ ...props, ...changes })) }
}

function bodyNames(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll("tbody tr td:first-child")).map(
    (c) => c.textContent ?? "",
  )
}

describe("DataTable under hidePagination", () => {
  it("renders every row, not the first page of them", () => {
    const { container } = renderTable({ hidePagination: true })
    const names = bodyNames(container)

    expect(names).toHaveLength(14)
    expect(names.at(0)).toBe("Group 1")
    expect(names.at(-1)).toBe("Group 14")
  })

  it("shows as many rows as the toolbar says are there", () => {
    const { container } = renderTable({
      hidePagination: true,
      rowLabel: { one: "group", many: "groups" },
    })
    const strip = container.querySelector("div.border-b") as HTMLElement

    expect(strip.textContent).toContain("14 groups")
    expect(bodyNames(container)).toHaveLength(14)
  })

  it("ignores initialPageSize rather than capping at it", () => {
    const { container } = renderTable({ hidePagination: true, initialPageSize: 5 })
    expect(bodyNames(container)).toHaveLength(14)
  })

  it("renders no pagination footer", () => {
    const { container, queryByText } = renderTable({ hidePagination: true })
    expect(queryByText(/rows per page/i)).toBeNull()
    expect(container.textContent).not.toMatch(/Page \d+ of \d+/)
  })

  it("survives an empty list, where a zero page size would be invalid", () => {
    const { container } = renderTable({ hidePagination: true, data: [] })
    expect(bodyNames(container)).toHaveLength(0)
  })
})

describe("DataTable with its footer", () => {
  it("still pages, at the default ten", () => {
    const { container } = renderTable({})
    expect(bodyNames(container)).toHaveLength(10)
  })

  it("still honours initialPageSize", () => {
    const { container } = renderTable({ initialPageSize: 5 })
    expect(bodyNames(container)).toHaveLength(5)
  })
})

describe("DataTable pagination after record changes", () => {
  // TanStack queues auto-resets in a microtask. Settle the initial row model
  // before navigating, and flush refreshed props with async act so assertions
  // cannot pass just before a queued reset sends the table back to page 1.
  it("stays on page 12 after a batch deletion when that page still exists", async () => {
    const data = groups(140)
    const view = renderTable({ data })
    await act(async () => {})
    for (let i = 0; i < 11; i++) {
      fireEvent.click(view.getByRole("button", { name: "Go to next page" }))
    }
    expect(view.getByText("Page 12 of 14")).toBeTruthy()

    // Remove the ten records selected on page 12, then receive refreshed props.
    await act(async () => view.update({ data: data.filter((_, i) => i < 110 || i >= 120) }))

    expect(view.getByText("Page 12 of 13")).toBeTruthy()
    expect(bodyNames(view.container)).toEqual(data.slice(120, 130).map((row) => row.name))
  })

  it("preserves the page and page size after an update or equivalent server refresh", async () => {
    const data = groups(40)
    const view = renderTable({ data, initialPageSize: 20 })
    await act(async () => {})
    fireEvent.click(view.getByRole("button", { name: "Go to next page" }))

    await act(async () => view.update({ data: data.map((row) => ({ ...row, name: `${row.name} updated` })) }))

    expect(view.getByText("Page 2 of 2")).toBeTruthy()
    expect(bodyNames(view.container)).toHaveLength(20)
    expect(bodyNames(view.container)[0]).toBe("Group 21 updated")

    await act(async () => view.update({ data: data.map((row) => ({ ...row })) }))
    expect(bodyNames(view.container)[0]).toBe("Group 21")
    expect(view.getByText("Page 2 of 2")).toBeTruthy()
  })

  it("moves to the nearest remaining page when deletion removes the last pages", async () => {
    const view = renderTable({ data: groups(125) })
    await act(async () => {})
    fireEvent.click(view.getByRole("button", { name: "Go to last page" }))
    expect(view.getByText("Page 13 of 13")).toBeTruthy()

    await act(async () => view.update({ data: groups(115) }))

    expect(view.getByText("Page 12 of 12")).toBeTruthy()
    expect(bodyNames(view.container)).toEqual(groups(115).slice(110).map((row) => row.name))
    expect((view.getByRole("button", { name: "Go to next page" }) as HTMLButtonElement).disabled).toBe(true)

    // A later addition must not resurrect the invalid page we moved away from.
    await act(async () => view.update({ data: groups(125) }))
    expect(view.getByText("Page 12 of 13")).toBeTruthy()
  })

  it("returns to page 1 for an empty result and can show records added afterwards", async () => {
    const view = renderTable({ data: groups(30) })
    await act(async () => {})
    fireEvent.click(view.getByRole("button", { name: "Go to last page" }))

    await act(async () => view.update({ data: [] }))

    expect(view.getByText("Page 1 of 1")).toBeTruthy()
    expect(bodyNames(view.container)).toEqual([])
    expect(view.getByText("No results.")).toBeTruthy()
    for (const name of ["Go to first page", "Go to previous page", "Go to next page", "Go to last page"]) {
      expect((view.getByRole("button", { name }) as HTMLButtonElement).disabled).toBe(true)
    }

    await act(async () => view.update({ data: groups(30) }))
    expect(view.getByText("Page 1 of 3")).toBeTruthy()
    expect(bodyNames(view.container)[0]).toBe("Group 1")
  })

  it("still starts at the first page when the user changes the sort order", async () => {
    const view = renderTable({ data: groups(30) })
    await act(async () => {})
    fireEvent.click(view.getByRole("button", { name: "Go to last page" }))

    await act(async () => fireEvent.click(view.getByRole("button", { name: "Sort by Name ascending" })))

    expect(view.getByText("Page 1 of 3")).toBeTruthy()
    expect(bodyNames(view.container)[0]).toBe("Group 1")
  })
})
