import type { WebinarSession } from "@prisma/client";

/** "YYYY-MM-DDTHH:mm" in IST, for <input type="datetime-local">. */
function istInput(d: Date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value]),
  );
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
const money = (minor: number) => (minor / 100).toFixed(2);

/** Shared create/edit form. Prices are typed in rupees / dollars and converted to minor units on the server. */
export function SessionForm({
  action,
  session,
  submitLabel,
}: {
  action: (fd: FormData) => Promise<void>;
  session?: WebinarSession;
  submitLabel: string;
}) {
  return (
    <form action={action} className="adm-form">
      {session && <input type="hidden" name="id" value={session.id} />}
      <label>
        Title
        <input
          name="title"
          required
          minLength={3}
          maxLength={200}
          defaultValue={session?.title ?? ""}
        />
      </label>
      <label>
        Start date and time (IST)
        <input
          name="startsAt"
          type="datetime-local"
          required
          defaultValue={session ? istInput(session.startsAt) : ""}
        />
      </label>
      <div className="row">
        <label>
          Capacity (seats)
          <input
            name="capacity"
            type="number"
            min={1}
            max={10000}
            step={1}
            required
            defaultValue={session?.capacity ?? 40}
          />
        </label>
        <span />
      </div>
      <div className="row">
        <label>
          India price, ₹ (before 18% GST)
          <input
            name="priceInr"
            inputMode="decimal"
            required
            pattern="\d{1,7}(\.\d{1,2})?"
            defaultValue={session ? money(session.pricePaise) : "149.00"}
          />
        </label>
        <label>
          International price, $ (flat, no GST)
          <input
            name="priceUsd"
            inputMode="decimal"
            required
            pattern="\d{1,7}(\.\d{1,2})?"
            defaultValue={session ? money(session.priceUsdCents) : "9.99"}
          />
        </label>
      </div>
      <div>
        <button className="adm-btn" type="submit">
          {submitLabel}
        </button>
      </div>
    </form>
  );
}
