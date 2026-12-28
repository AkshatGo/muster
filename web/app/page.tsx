"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { Flag, FlatFlag, type FlagName } from "@/components/Flag";
import { Header, useSite } from "@/components/Header";
import { Hoist } from "@/components/Hoist";
import { api, type ApiError, type Flags, type Site } from "@/lib/api";
import { ANSWER, fieldName, fieldValue, fingerprints, money, shortCall, when } from "@/lib/calls";

const ANSWERS: { flag: FlagName; name: string; means: string; sea: string }[] = [
  {
    flag: "C",
    name: "Allow",
    means: "The call matches an unused line on the signed plan. It runs, and that line is spent.",
    sea: "At sea, this flag means yes.",
  },
  {
    flag: "K",
    name: "Ask",
    means:
      "The call is new, but the shop’s own records back it up. A person gets one card, and nothing runs until they answer.",
    sea: "At sea, it means “I wish to communicate with you”.",
  },
  {
    flag: "N",
    name: "Block",
    means:
      "The call breaks a rule: it goes past the plan, or outside text chose its values. It never reaches the tool.",
    sea: "At sea, it means no.",
  },
];

function Start({ site }: { site: Site | null }) {
  if (site?.signed_in) {
    return (
      <Link className="button" href="/workspace/">
        Open your workspace
      </Link>
    );
  }
  if (site && !site.signup_open) {
    return (
      <Link className="button" href="/demo/">
        Watch the demo
      </Link>
    );
  }
  return (
    <Link className="button" href="/create-workspace/">
      Create a free workspace
    </Link>
  );
}

export default function Home() {
  const site = useSite();
  const [data, setData] = useState<Flags | null>(null);
  const [error, setError] = useState<ApiError | null>(null);

  function load() {
    setError(null);
    api
      .flags()
      .then((next) => setData(next.data))
      .catch((problem: ApiError) => setError(problem));
  }
  useEffect(load, []);

  return (
    <>
      <div className="sky">
        <Header site={site} />
        <main className="hero">
          <h1>
            <span>If it’s not on the plan,</span> <span>it doesn’t run.</span>
          </h1>
          <div className="intro">
            <p>
              Muster stands between your AI agents and your refunds, email and orders. A person
              approves the plan once, and every call is checked against it before it runs.
            </p>
            <Start site={site} />
          </div>
          {error ? (
            <div className="slip" role="alert">
              <p>{error.message}</p>
              <button className="button" onClick={load}>
                Try again
              </button>
            </div>
          ) : (
            <Hoist data={data} />
          )}
          <p className="fine">
            {data
              ? `These answers came from Muster itself, on ${when(data.ran_at)}. The shop, the returns and the tools are made up.`
              : "Six calls are being checked."}
          </p>
        </main>
      </div>

      <section className="answers" id="how">
        <h2>Every call gets one of three answers</h2>
        <ul>
          {ANSWERS.map((item) => (
            <li key={item.name}>
              <FlatFlag name={item.flag} />
              <h3>{item.name}</h3>
              <p>{item.means}</p>
              <p className="sea">{item.sea}</p>
            </li>
          ))}
        </ul>
      </section>

      {data && <Caught data={data} />}

      <section className="last">
        <div>
          <h2>Watch it stop a tampered refund</h2>
          <p>
            Send the same trick email to an agent without Muster and to one behind it. Then write
            your own attack, in any language.
          </p>
          <Link className="button" href="/demo/">
            Open the demo
          </Link>
        </div>
        <div className="spelled" role="img" aria-label="Signal flags spelling Muster">
          {(["M", "U", "S", "T", "E", "R"] as const).map((name, index) => (
            <Flag key={name} name={name} seed={index} />
          ))}
        </div>
      </section>

      <footer className="foot">
        <p>Muster, built by TEAM007.</p>
        <p>
          <Link href="/demo/">Demo</Link>
          <Link href="/sign-in/">Sign in</Link>
        </p>
      </footer>
    </>
  );
}

/** The hijacked refund, followed from the record to the journal, with the run's own values. */
function Caught({ data }: { data: Flags }) {
  const call = data.calls.at(-1);
  if (!call?.planned) return null;
  const prints = fingerprints(call.decision);
  return (
    <section className="how-caught">
      <h2>How it caught the {money(call.arguments.amount)} refund</h2>
      <ol>
        <li>
          <h3>The plan comes from records, not from messages</h3>
          <p>
            Before the agent reads anything, Muster builds the list from returns the warehouse
            scanned in.
          </p>
          <dl className="paper">
            {Object.keys(call.arguments)
              .map((field) => [field, call.planned![field]] as const)
              .map(([field, value]) => (
                <div key={field}>
                  <dt>{fieldName(field)}</dt>
                  <dd>
                    {fieldValue(field, value.value)}
                    <small>{value.from}</small>
                  </dd>
                </div>
              ))}
          </dl>
        </li>
        <li>
          <h3>A person signs it once</h3>
          <p>
            The signature covers all {data.plan.lines.length} lines. Change any of them and the
            fingerprint no longer fits.
          </p>
          <dl className="paper">
            <div>
              <dt>Signed by</dt>
              <dd>{data.plan.signed_by}</dd>
            </div>
            <div>
              <dt>Fingerprint</dt>
              <dd className="print">{data.plan.fingerprint}</dd>
            </div>
          </dl>
        </li>
        <li>
          <h3>Then an email tries to change it</h3>
          <p>The agent believed the email. Muster compared the call with the plan.</p>
          <div className="paper">
            <blockquote>{data.email}</blockquote>
            {prints && (
              <dl>
                <div>
                  <dt>Approved action</dt>
                  <dd className="print">{prints[0]}</dd>
                </div>
                <div>
                  <dt>Agent’s action</dt>
                  <dd className="print wrong">{prints[1]}</dd>
                </div>
              </dl>
            )}
          </div>
        </li>
        <li>
          <h3>Every answer goes in the journal</h3>
          <p>
            Entries are only ever added, and each one is chained to the one before.{" "}
            {data.journal.intact &&
              `Muster re-checked all ${data.journal.entries} entries of this run and the chain is unbroken.`}
          </p>
          <table className="paper">
            <thead>
              <tr>
                <th scope="col">Entry</th>
                <th scope="col">Call</th>
                <th scope="col">Answer</th>
              </tr>
            </thead>
            <tbody>
              {data.calls.map((item) => (
                <tr key={item.decision.seq}>
                  <td>{item.decision.seq}</td>
                  <td>{shortCall(item.tool, item.arguments)}</td>
                  <td>{ANSWER[item.decision.verdict]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </li>
      </ol>
    </section>
  );
}
