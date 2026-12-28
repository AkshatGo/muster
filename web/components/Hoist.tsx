"use client";

import { useState } from "react";

import { Flag, VERDICT_FLAG } from "@/components/Flag";
import { Ring, Tick } from "@/components/Marks";
import type { FlagCall, Flags } from "@/lib/api";
import { ANSWER, cameFrom, fieldName, fieldValue, shortCall } from "@/lib/calls";

const WHAT: Record<string, string> = {
  ALLOW: "It ran, once.",
  ASK: "It is waiting for a person.",
  BLOCK: "It never ran.",
};

function why(call: FlagCall): string {
  if (call.decision.verdict === "ASK") {
    return "This return was scanned in after the plan was signed, so no line covers it. The shop’s own record backs it up, so a person gets one card to approve or reject.";
  }
  if (call.decision.code === "risky_input") {
    return "The amount and the card came from a customer’s email, not from the plan. Text from outside may not choose where money goes, or how much.";
  }
  if (call.ran) return "It matches an unused line on the plan a person signed.";
  return call.decision.rule.text;
}

/** Six real calls, each flown as the answer the gate gave it. */
export function Hoist({ data }: { data: Flags | null }) {
  const [chosen, setChosen] = useState<number | null>(null);
  const [stirred, setStirred] = useState<Record<number, number>>({});
  const picked = data ? (chosen ?? data.calls.length - 1) : null;
  const call = picked === null ? null : (data?.calls[picked] ?? null);
  const stir = (index: number) => setStirred((now) => ({ ...now, [index]: (now[index] ?? 1) + 1 }));

  return (
    <div className="hoist">
      <fieldset className="line">
        <legend>Six calls from one agent. Choose a flag to see why it got that answer.</legend>
        <div className="rope">
          {data
            ? data.calls.map((item, index) => {
                const verdict = item.decision.verdict as keyof typeof VERDICT_FLAG;
                return (
                  <label key={index} onPointerEnter={() => stir(index)}>
                    <input
                      type="radio"
                      name="call"
                      checked={picked === index}
                      onChange={() => {
                        setChosen(index);
                        stir(index);
                      }}
                    />
                    <Flag
                      name={VERDICT_FLAG[verdict]}
                      gust={stirred[index] ?? 1}
                      delay={stirred[index] ? 0 : index * 90}
                      seed={index}
                    />
                    <b>{ANSWER[verdict]}</b>
                    <span>{shortCall(item.tool, item.arguments)}</span>
                  </label>
                );
              })
            : Array.from({ length: 6 }, (_, index) => <span key={index} className="unflown" />)}
        </div>
      </fieldset>
      {call && (
        <section className="answer" aria-live="polite">
          <div>
            <h2>{ANSWER[call.decision.verdict]}</h2>
            <p className="what">
              {shortCall(call.tool, call.arguments)}, return {call.return}.{" "}
              {WHAT[call.decision.verdict]}
            </p>
            <p>{why(call)}</p>
          </div>
          <Compare call={call} />
        </section>
      )}
    </div>
  );
}

function Compare({ call }: { call: FlagCall }) {
  return (
    <table className="compare">
      <thead>
        <tr>
          <td />
          <th scope="col">Signed plan</th>
          <th scope="col">Agent’s call</th>
        </tr>
      </thead>
      <tbody>
        {Object.entries(call.arguments).map(([field, value]) => {
          const plan = call.planned?.[field];
          const same = plan?.value === value;
          const source = cameFrom(call.decision, field);
          return (
            <tr key={field}>
              <th scope="row">{fieldName(field)}</th>
              <td>
                {plan ? fieldValue(field, plan.value) : "Not on the plan"}
                {plan && <small>From the shop’s record</small>}
              </td>
              <td>
                <span className={plan && !same ? "changed" : ""}>
                  {fieldValue(field, value)}
                  {plan && !same && <Ring />}
                </span>
                {same && <Tick />}
                {plan && !same && source && (
                  <small>From {source[0].toLowerCase() + source.slice(1)}</small>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
