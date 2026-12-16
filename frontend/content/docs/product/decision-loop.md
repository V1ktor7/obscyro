---
# The English of docs/decision-loop.md. When that page changes, bring this one up to date, then run `npm run docs:stamp`.
title: "The decision loop"
description: "Obscyro does not decide. It helps a person decide, by showing what is measured, what has been tried and what each option would change."
source: "docs/decision-loop.md"
translatedFrom: "dde75f01eed733ba"
---

Obscyro does not decide. It helps a person decide, by showing what is measured, what has been tried and what each option would change, leaving nothing to chance.

The loop holds for any health event, not only an epidemic: a heat wave, an outage, a strike, a shortage.

## The seven steps

```mermaid
flowchart LR
    S1["1. Signal<br/>an alert or a question"] --> S2["2. Situation<br/>what the twin and the run show"]
    S2 --> S3["3. Precedents<br/>what happened before, published sources"]
    S3 --> S4["4. Measured effects<br/>what each factor changed"]
    S4 --> S5["5. Tested options<br/>each option run through the engine"]
    S5 --> S6["6. Recommendation<br/>options compared, a person decides"]
    S6 --> S7["7. Follow-up<br/>expected against observed"]
    S7 --> S1
```

## Who does what

```mermaid
flowchart TD
    P["A person<br/>asks the question, validates, decides"] --> M["The language model<br/>chooses what to read, explains"]
    M --> T1["Twin and ontology"]
    M --> T2["Imported data"]
    M --> T3["Simulation engine"]
    M --> T4["Online search,<br/>authorised sources"]
    M --> T5["Factor engine"]
    M --> T6["Number verifier"]
    T6 --> P
```

The model orchestrates and explains. Facts come from tools; arithmetic, from a calculator; the decision, from a person.

## Where it stands

| Step | State | Where |
|---|---|---|
| 1. Signal | **Delivered**: an alert reaches every page of the Studio. Thresholds are evaluated every five seconds, the shell reads a single alert feed every three seconds, a banner announces what has just opened, and one click leads to the unit or to the signal. The Response board refreshes on its own. Each alert says how old its own value is, from what its measure reads and not from the whole unit, and what that age is worth. From the writing of a piece of data to its alert on screen: a little over nine seconds at worst. A signal that opens has the responses prepared for its kind retested on the current state (step 6). The Response board shows first what needs somebody: the signals of alerts that cleared and that nobody has touched are set apart, always counted, and close in a batch with a reason; an acknowledgement holds for as long as the condition holds. A rule can also look at a shown model's forecast: an alert is then raised ahead, with the notice the rule asks for, said everywhere as a forecast, never counted among the measured alerts, and with no signal (A20). Still open: a signal's card keeps the figure of the moment it was raised, without saying so ([issue 33](https://github.com/V1ktor7/obscyro/issues/33)); a measure whose source declares no time, such as wastewater, has an unknown age ([issue 34](https://github.com/V1ktor7/obscyro/issues/34)) | [Algorithms](/docs/product/algorithms), D5 and A20 |
| 2. Situation | **Delivered**: the analyst, Ask tab. Twenty reference questions say what a good answer must contain. It also reads live: what is open now, and the figures of a unit as its page shows them, each with its age. A unit's sheet and the inspector of the network map give, for each measure, the change since the reading kept before; a figure of the day before is said to be one, with its 30-day mean; a measure without a value says why; and the source of the figures is written, from the twin's own text. An alert, a signal or a unit opens a situation card: the live figures with their age, the alert, the stage of the signal and a question already written for the analyst, readable even when it is switched off. The analyst is one click away on every page of the Studio. What it can use is shown on screen (the “What it can use” tab), and a project declares its own reading tools from the Studio, by function types: a count or a total over objects of the twin, by unit or by site, a list of objects, a formula, the history of a measure, rows of a dataset. A formula can read a measure of a site, as last read or as a shown model forecasts it, and an assumed number, declared as such. A declared tool is tried without a model, and its figures are checked like those of the tools of the code. On the Network page, under the forecast of a site, what follows from it is computed by the formulas of the project that read it: each figure with its range, what it is computed from and what is assumed. On the same page, an alert opens in the left panel: what is measured, what is forecast, the room left in the nearest units at the hour of the peak, and the declared actions set against that peak | [The analyst](/docs/product/analyst), [Algorithms](/docs/product/algorithms), A15, A19 and D10 |
| 3. Precedents | **On the server, with no screen** since the old Scenarios page was removed (16 December 2026). Online search in the sources the project authorises, candidates with a link and a quoted passage, accepted or rejected by a person, a calendar the analyst reads (`list_events`). The Investigate tab runs the same search around a series (stage 4): an event is accepted there, taken out there, and the sources are set there. An event is a dated marker: it is tied to no territory and does not enter the engine | [The analyst](/docs/product/analyst), [Algorithms](/docs/product/algorithms), A10 |
| 4. Measured effects | **Delivered in part**: the investigation of a series, Investigate tab of the Analyst panel of the Network page. For a unit, a measure and a span, the program reads the series kept, marks in it the episodes beyond the alert threshold, reads the calendar and the neighbouring units; the analyst searches online for events; then each event is set beside the series: the episode it goes with, the days apart, the means of the days before and after, the reasons to doubt. Every step is shown while the work is done and kept in the journal. It is a coincidence in time, said as such: what each factor changed is not measured. The pieces that would do it (lags, replication across episodes) exist without being connected | [The analyst](/docs/product/analyst), [Algorithms](/docs/product/algorithms), A13 and C3 |
| 5. Tested options | **Delivered** for an action counted on a forecast: the Scenario mode of the network map ([Algorithms](/docs/product/algorithms), A18). The test by the engine stays **on the server, with no screen**, since the old Scenarios page was removed (16 December 2026). Up to three options per objective, each run through the engine. An option is made of capacity, measures, transfers of patients or a recorded response (those of the Events page and those of the engine), tested by the same run; it can replace or remove a choice the scenario already holds. When the twin declares a price list, a capacity is tested in a mode (normal, rush), and a day the mode's delay does not allow is refused. What an option may contain is set by project, through action types declared in the Studio: what each changes, its bounds, its delay in hours, the function that gives its size when it names one, who can approve it. A proposal out of bounds, or of a size the function did not return, is refused before it runs. A release of places and what the twin does not hold (staff, stocks) are declared too, with their delay: they are listed, no run applies them, and no option contains one. On the Network page, when the forecast of a site passes its alert threshold, the action types that apply there are set against the forecast peak: which can be ready in time, decided now, and which come too late. Under each type ready in time that says in which measure of the site its size is counted, the page writes what it would change at the peak: the forecast measure with it and what follows from it with it, beside the same figures with no action, and the result of all of them together. It is a count by the program on the forecast, not a run and not a tested option: nothing is simulated or ranked there. A transfer is counted there to the nearest unit that has room at the hour of the peak, never for more patients than that room, and it says so. A person can pick an action there and record their decision (step 7). The same page has a Scenario mode: several of those actions gathered into scenarios A, B, C, counted together step by step on the forecast and compared at the hour of the peak, without a run; applying a scenario records its actions as decisions | [The analyst](/docs/product/analyst), [Algorithms](/docs/product/algorithms), A4, A8, A12, A14, A16, A17 and A18 |
| 6. Recommendation | **On the server, with no screen** since the old Scenarios page was removed (16 December 2026), except the prepared responses, which are read and engaged on the situation card; no page prepares a new one any more. What the server does: the scenario as it is beside each option, levels of evidence assigned by the program, the mechanism in one sentence, trade-offs left to the person, no ranking. Each option is read on three counts: what it changes, the day it can be ready, what it costs. The cost comes from two places: what the engine counted for a recorded response, and what the twin's price list gives for the capacity opened, line by line, in whole cents, with its source or the “demo price” mark. An option that costs as much or more than another for as much or more waiting is marked as dominated, from the runs; those no other beats on both counts are marked too, without being ranked among themselves, and no score mixes waiting and money. Limits: only the capacity opened is priced, not a measure nor a transfer ([issue 39](https://github.com/V1ktor7/obscyro/issues/39)); the cost is that of the choices, not that of the network; a twin with no price list has no price. A tested option can be kept, through the API, as a prepared response for a kind of signal; the situation card of a signal of that kind shows it with the figures of its test and what it is worth today, and one click engages it. As soon as a signal opens, the engine retests every response prepared for its kind on the network as it is, without a language model; the card shows that result in place of the kept test, with the time of the test. The retest starts when the signal opens only: not yet on request ([issue 26](https://github.com/V1ktor7/obscyro/issues/26)) | [The analyst](/docs/product/analyst), [Algorithms](/docs/product/algorithms), A8, A9, A11 and A12 |
| 7. Follow-up | **Partly delivered**: the decision is recorded with the figures of the tested run, the expected cost and the prices it was counted from, and can be taken on a signal, which it moves one stage forward; and its expected arrivals are compared, through the API and with no screen, with the observed series linked to the scenario. On a signal's situation card, the decision is read back with what was measured afterwards: the measure that raised the signal at the decision, then the lowest, the highest and the last reading, the delay between the signal and the decision, what became of the alert, and what the tested run gave. Measured and expected are set side by side and never subtracted: the run and the twin do not count the same thing. The threshold editor gives, by rule, the share of signals closed as false positives. On the Network page, a decision is also taken on a forecast: the action retained before a forecast peak is recorded with what the server counted of it, drawn on the timeline with its review, then read again, once the instant has come, beside what the twin read then. That decision rests on no run, and is not linked to a signal yet. Limits: a change measured after a decision is not its effect; the history starts on 22 November 2026, except what was caught up from kept copies, which is marked as such | [The analyst](/docs/product/analyst), [Algorithms](/docs/product/algorithms), A6, A9, A17 and D11 |

Putting the analyst into service ([issue 5](https://github.com/V1ktor7/obscyro/issues/5)) is done: key set, end-to-end test, reference questions, the page's guide, two engine defects fixed.

**This table is updated at the end of every issue.**

## Order of construction

1. Put the analyst into service and make it reliable: [issue 5](https://github.com/V1ktor7/obscyro/issues/5). **Done.** Next: replay the reference questions with a command, without a browser ([issue 10](https://github.com/V1ktor7/obscyro/issues/10)), **done**: the server does the run, the script asks for the key in the terminal, and the whole set passes twice in a row against production.
2. Options tested by the engine, recommendation, recorded decision: [issue 6](https://github.com/V1ktor7/obscyro/issues/6). **Done.** Next: the test of an option shortened by one pass, and its duration measured ([issue 8](https://github.com/V1ktor7/obscyro/issues/8), **done**), letting an option replace or remove a choice of the scenario ([issue 9](https://github.com/V1ktor7/obscyro/issues/9), **done**).
3. Validated online search and the calendar of events: [issue 7](https://github.com/V1ktor7/obscyro/issues/7). **Done.** Next: reduce the token cost of a search ([issue 11](https://github.com/V1ktor7/obscyro/issues/11), **done**).
4. Live: from the alert to the decision in one click. Six issues, in this order.
   1. The alert reaches every page, with a link to its unit: [issue 12](https://github.com/V1ktor7/obscyro/issues/12). **Done.** Next: keep the Response board readable when alerts close by themselves ([issue 18](https://github.com/V1ktor7/obscyro/issues/18)), **done**; give each alert the age of its own value ([issue 19](https://github.com/V1ktor7/obscyro/issues/19)), **done**; undo an acknowledgement and reopen a signal closed in a batch ([issue 32](https://github.com/V1ktor7/obscyro/issues/32), set aside); say on a signal's card the value now and the value when it was raised ([issue 33](https://github.com/V1ktor7/obscyro/issues/33)); read the age of alerts one morning and give an age to the readings that declare none ([issue 34](https://github.com/V1ktor7/obscyro/issues/34), set aside).
   2. A situation card opens from an alert, with the analyst inside: [issue 13](https://github.com/V1ktor7/obscyro/issues/13). **Done.** Follow-up done: the overview of the twin says that a unit can hold its capacity through its sub-units, apart from what is missing ([issue 21](https://github.com/V1ktor7/obscyro/issues/21)). Follow-up to do: say likewise that a unit holding only readings is not a site without capacity ([issue 23](https://github.com/V1ktor7/obscyro/issues/23)).
   3. Responses prepared per kind of signal, engaged with one click: [issue 14](https://github.com/V1ktor7/obscyro/issues/14). **Done.** Set aside: also keep a response of the Events page ([issue 22](https://github.com/V1ktor7/obscyro/issues/22)).
   4. The prepared responses retested on the state of the moment, as soon as an alert opens: [issue 15](https://github.com/V1ktor7/obscyro/issues/15). **Done.** Set aside: retest a response on request, and when its card is opened again ([issue 26](https://github.com/V1ktor7/obscyro/issues/26)).
   5. The two option engines brought together, recorded responses and stamps: [issue 16](https://github.com/V1ktor7/obscyro/issues/16). **Done.** Set aside: say in one sentence why a tool of the analyst refuses an input ([issue 27](https://github.com/V1ktor7/obscyro/issues/27)).
   6. The follow-up of a decision attached to its signal: [issue 17](https://github.com/V1ktor7/obscyro/issues/17). **Delivered.** Its test in production waits until a scenario can run in the project that holds the alerts ([issue 42](https://github.com/V1ktor7/obscyro/issues/42)).
5. The twin's history: keeping the readings of each measure, by unit, and showing them on a unit's sheet ([issue 35](https://github.com/V1ktor7/obscyro/issues/35)). **Done.** Next, with no issue yet: have the situation card and the analyst read those readings, and keep the built-in counts too.
6. The ministry's open data, live. The full hourly emergency census, read by a sync, and all its figures on a unit's sheet and the inspector of the network map ([issue 36](https://github.com/V1ktor7/obscyro/issues/36)). **Done.** Next: say on an alert that a value is a figure of the day before ([issue 40](https://github.com/V1ktor7/obscyro/issues/40)); pause and resume a sync from the Studio ([issue 41](https://github.com/V1ktor7/obscyro/issues/41)); manage the twin's layers from the Studio ([issue 38](https://github.com/V1ktor7/obscyro/issues/38)), then the surgery waiting list by region, as a layer on the map ([issue 37](https://github.com/V1ktor7/obscyro/issues/37)).
7. A history models can read. The twin's measures and the datasets declared are series, read on a regular grid, with their gaps and “as known at”; a series is caught up from the copies kept before it, through today's pipeline and measures, with nothing written in the ontology ([issue 45](https://github.com/V1ktor7/obscyro/issues/45), [Algorithms](/docs/product/algorithms), D12). **Done.** Next: importing a forecasting model that is already trained, scoring it against a reference and showing its forecast on the map ([issue 46](https://github.com/V1ktor7/obscyro/issues/46), [Algorithms](/docs/product/algorithms), C6). **Done**: the contract, the two rules to beat (“the same hour, a week before” and “the last value holds”), the verification on a sample, the replay on the past, the trial with its frozen forecasts, the display rule, the import screen (Models › Imported models), the model service (`model-service/`, first model: Chronos-2) and the forecast on the Network page: in the inspector of a site, where it is drawn after what was measured, on the timeline, and on the map, which can be painted 6, 24 or 48 hours from now from each site's forecast ([Algorithms](/docs/product/algorithms), D10). In the same inspector, what the model had forecast over the last seven days is held against what was measured, at a lead one picks: the range forecast, the reading over it, the gap of each hour as a share of the measure, and the figures of the window, counted by the program; the same range is also read on the timeline, behind the series, over the timeline's window ([Algorithms](/docs/product/algorithms), C6 and D10). When that forecast passes the alert threshold, the inspector lists what the establishment can still do before the peak: the action types of the project, ordered by delay, in time or too late ([Algorithms](/docs/product/algorithms), A14 and D10). The model service only runs once an administrator has created it on the host. What follows from a forecast (the patients beyond the stretchers, the nurses needed) is computed by formulas the project declares, with its range and what is assumed, and is written under the forecast in the inspector ([Algorithms](/docs/product/algorithms), A15 and D10). What each action ready in time would change at that peak and in those figures is counted by the program and written under the action, with no run and no language model ([Algorithms](/docs/product/algorithms), A16). The forecast at the scale of a region or the network is not done; nor is choosing an action on that page and recording it as a decision.
8. After that, with no issue yet: reading the whole network at a past date (its objects, and not only its measures), the factor engine, stocks and the allocation of scarce resources, staff in the twin.

### Why live comes before the rest

In health care there is not always time to click. Today, going from an alert to a tested option takes about ten clicks and several minutes: changing page, finding the unit, building a scenario, writing an objective, waiting for the engine. This work reverses the order of the job.

| | In calm times | Live |
|---|---|---|
| What you do | Build events, test responses, keep the ones that hold | Recognise the situation, confirm a response already tested |
| Where | The Scenario mode of Network, Events, Profiles | A situation sheet, opened with one click from the alert |
| What the language model does | Proposes and explains options | Prepares the sheet in the background and answers questions; never on the path of a click |
| What the engine does | Tests each response | Retests the prepared responses on the state of the moment |

Three things do not change. A person decides: the decision becomes one click because the work was done beforehand, not because the system decides. Every live figure carries its age, because acting fast on old data is the real danger. And Obscyro records and follows a decision; it triggers nothing in the institution's systems.

## What makes the loop general

**One sheet per type of event.** It says: the signals that announce it, its dynamics, the gates it touches, the possible levers, the evidence available, the objective to hold.

**Four gates.** Every event touches the network through one of them:

| Gate | What changes | Example |
|---|---|---|
| Demand | More people need care | Epidemic, heat wave |
| Capacity | Less to care with | Outage, strike, closed beds |
| Access | Care can no longer be reached | Road cut, flood |
| Care | Each patient needs more, or for longer | A more severe strain |

**Five families.** Contagious, exposure, sudden shock, capacity failure, slow drift.

**Two speeds.** Preparation, when there is time to try; live, when the event is here.

**Three levels of evidence**, never mixed on screen:

| Level | What it is |
|---|---|
| Measured | Read from the twin or the network's data |
| Published | Taken from an official source, with its link |
| Assumption | Set by the person or by the scenario, and said to be so |

**An unknown event** follows the same path: one says through which gate it enters, runs it through the engine, and everything that is not measured is marked as an assumption.

## Allocating scarce resources

Medicines, vaccines, open beds: two kinds of resources, what treats and what prevents. The twin will have to hold their stocks, and the engine compute what an allocation changes. **Who goes first is a choice of values: it belongs to a person**, and the tool presents it as such instead of settling it.

## The rules

1. No figure without a tool or a source.
2. The model reads and explains; a person decides.
3. What the AI writes is a proposal, validated by a click.
4. A run is not a forecast.
5. The system follows the network, never people.
6. “It worked in the past” is not enough: an option is tested in the engine, under today's conditions, and its mechanism is explained.
7. A decision is recorded with the result expected of it, to be set against what happens.
