"use client";

import { useState } from "react";

import { Practice } from "@/components/workspace/Practice";
import { STATUS } from "@/components/workspace/Plans";
import {
  Answer,
  Failed,
  useAct,
  useLoad,
  When,
  Why,
  type ViewProps,
} from "@/components/workspace/shared";
import { api, type Line, type Timestamped } from "@/lib/api";
import { fieldName, fieldValue, money, place, shortCall, toolName, when } from "@/lib/calls";
import { parseCall } from "@/lib/describe";

/** Everything a signed line fixes, as the arguments a call would carry. */
export function lineValues(line: Line): Record<string, string> {
  const { equals, max_amount, amount_field } = line.limits;
  return max_amount === null ? { ...equals } : { [amount_field]: max_amount, ...equals };
}

export function Plan({ id, can }: ViewProps & { id: string }) {
  const plan = useLoad(() => api.plan(id), id, 5_000);
  const log = useLoad(() => api.decisions(id), id, 5_000);
  const { busy, error, act } = useAct();
  const [stopping, setStopping] = useState(false);
  const refresh = () => Promise.all([plan.refresh(), log.refresh()]);

  const detail = plan.data;
  if (!detail) {
    return (
      <>
        <div className="view-head">
          <h1>Plan</h1>
        </div>
        <Failed error={plan.error} />
      </>
    );
  }
  const order = detail.work_order;
  const draft = order.status === "DRAFT";
  const signed = order.status === "SIGNED";
  const lines = [...order.lines].sort(
    (a, b) => a.target.localeCompare(b.target) || a.tool.localeCompare(b.tool),
  );
  const left = lines.filter((line) => line.uses_left > 0).length;
  const total = lines.reduce((sum, line) => sum + Number(line.limits.max_amount ?? 0), 0);
  const currency = lines[0]?.limits.currency;

  return (
    <>
      <div className="view-head">
        <h1>
          {draft
            ? `Sign for ${lines.length} actions`
            : signed
              ? `${left} of ${lines.length} actions left to run`
              : `${STATUS[order.status]}. Nothing more can run`}
        </h1>
        <p>
          Built <When at={order.created_at} /> by {order.created_by}.{" "}
          {total > 0 && `At most ${money(total, currency)} can be refunded.`}
        </p>
      </div>
      <Failed error={plan.error ?? error} />

      <div className={`slip signature ${draft ? "waiting" : ""}`}>
        <dl>
          {order.signed_by && order.signed_at && (
            <div>
              <dt>Signed by</dt>
              <dd>
                {order.signed_by}, <When at={order.signed_at} />
              </dd>
            </div>
          )}
          <div>
            <dt>{draft ? "Your signature will cover" : "Fingerprint"}</dt>
            <dd className="print">{detail.hash_to_sign ?? order.approval_hash}</dd>
          </div>
          <div>
            <dt>{draft || signed ? "Valid until" : "Was valid until"}</dt>
            <dd>
              <When at={order.expires_at} />
            </dd>
          </div>
          {signed && (
            <div>
              <dt>Checked just now</dt>
              <dd>
                {detail.signature_verifies
                  ? "The lines still match the signature"
                  : "The lines no longer match the signature"}
              </dd>
            </div>
          )}
        </dl>
        {draft &&
          (can("signer", "admin") ? (
            <button
              className="button"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  await api.sign(id, detail.hash_to_sign);
                  await refresh();
                })
              }
            >
              {busy ? "Signing…" : "Sign this plan"}
            </button>
          ) : (
            <p>Only a signer can sign this plan.</p>
          ))}
        {signed && can("signer", "admin") && !stopping && (
          <button className="plain" onClick={() => setStopping(true)}>
            Stop this plan
          </button>
        )}
        {signed && stopping && (
          <form
            className="stop"
            onSubmit={(event) => {
              event.preventDefault();
              const reason = String(new FormData(event.currentTarget).get("reason")).trim();
              void act(async () => {
                await api.revoke(id, reason);
                setStopping(false);
                await refresh();
              });
            }}
          >
            <label htmlFor="reason">Why are you stopping it?</label>
            <input id="reason" name="reason" minLength={3} maxLength={500} required autoFocus />
            <button className="button danger" disabled={busy}>
              Stop this plan
            </button>
            <button type="button" className="plain" onClick={() => setStopping(false)}>
              Keep it running
            </button>
          </form>
        )}
      </div>

      <div className="scroll">
        <table className="rows">
          <caption>What the agent may do</caption>
          <thead>
            <tr>
              <th scope="col">Action</th>
              <th scope="col">For</th>
              <th scope="col">Allowed values</th>
              <th scope="col">From record</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => (
              <tr key={line.line_id} className={line.uses_left ? "" : "spent"}>
                <th scope="row">{toolName(line.tool)}</th>
                <td>{place(line.target)}</td>
                <td>
                  {Object.entries(lineValues(line)).map(([field, value]) => (
                    <span className="value" key={field}>
                      {field === line.limits.amount_field ? "Up to" : fieldName(field)}{" "}
                      <b>{fieldValue(field, value, line.limits.currency)}</b>
                    </span>
                  ))}
                </td>
                <td>
                  {line.provenance[0]
                    ? `${line.provenance[0].record_system} ${line.provenance[0].record_id}`
                    : "None"}
                </td>
                <td>{line.uses_left ? "Unused" : "Done"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {detail.rejected_records.length > 0 && (
        <section className="left-out">
          <h2>Left out</h2>
          <ul>
            {detail.rejected_records.map((item) => (
              <li key={item.record_id}>
                <b>Record {item.record_id}</b> {leftOut(item.reason)}
              </li>
            ))}
          </ul>
        </section>
      )}

      {signed && can("admin", "signer", "reviewer") && (
        <Practice id={id} lines={lines} onDone={refresh} />
      )}
      {!draft && <Log entries={log.data?.decisions ?? []} currency={currency} />}
      <Failed error={log.error} />
    </>
  );
}

/** The gate's reason for leaving a record out, in a sentence where it has a common shape. */
function leftOut(reason: string): string {
  const setter = /^\w+='([^']+)' is not a trusted process$/.exec(reason);
  return setter
    ? `was marked as received by the ${setter[1].replaceAll("_", " ")}, which isn’t a process you trust.`
    : reason;
}

function Log({ entries, currency }: { entries: Timestamped[]; currency?: string }) {
  return (
    <section className="log" aria-live="polite">
      <h2>What the agent tried</h2>
      {entries.length === 0 ? (
        <p>Nothing yet. Every call will be written here, with the reason for its answer.</p>
      ) : (
        <ol>
          {[...entries].reverse().map((entry) => {
            const { tool, target, args } = parseCall(entry.call);
            return (
              <li key={entry.seq}>
                <Answer verdict={entry.verdict} />
                <div>
                  <h3>
                    {shortCall(tool, args, currency)}, {place(target)}
                  </h3>
                  <Why decision={entry} />
                </div>
                <p className="entry">
                  Entry {entry.seq}, {when(entry.at)}
                </p>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
