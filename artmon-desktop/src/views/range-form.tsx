import type { FormEvent } from "react";
import type { HistoryQuery } from "../../electron/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function RangeForm({
  range,
  onRange,
}: {
  range: HistoryQuery;
  onRange: (range: HistoryQuery) => void;
}) {
  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    onRange({
      fromDate: String(data.get("fromDate") ?? range.fromDate),
      toDate: String(data.get("toDate") ?? range.toDate),
    });
  }

  return (
    <form className="flex flex-wrap items-end gap-3" onSubmit={submit}>
      <div className="grid gap-1.5">
        <Label htmlFor="from-date">From</Label>
        <Input id="from-date" name="fromDate" type="date" defaultValue={range.fromDate} />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="to-date">To</Label>
        <Input id="to-date" name="toDate" type="date" defaultValue={range.toDate} />
      </div>
      <Button type="submit">Apply range</Button>
    </form>
  );
}
