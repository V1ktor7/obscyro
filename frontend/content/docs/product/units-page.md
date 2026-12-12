---
# The English of docs/units-page.md. When that page changes, bring this one up to date, then run `npm run docs:stamp`.
title: "The Units page"
description: "Every unit of the twin, live, ranked on one measure: the ones in alert first, and the sheet of the unit you pick beside the list."
source: "docs/units-page.md"
translatedFrom: "5cd140c59629cbef"
---

Every unit of the twin, live, ranked on one measure. The page answers one question: which unit to read first. The ones in alert come first, the ones that report nothing for the measure chosen are folded away, and the sheet of the unit you pick stays beside the list.

It replaces a column of cards in no order, where four hundred units made a page thirty thousand pixels tall, with names cut short and a detail window that covered everything.

## Three states, never mixed

You choose a measure in the **Measure** menu: the ones the organisation defined, then four counts every twin has (linked objects, age of the data, patients, beds). Each unit is then in one state, and only one.

```mermaid
flowchart TD
    U["A unit of the twin"] --> A{"An open alert on it?"}
    A -->|"yes"| S1["In alert<br/>whatever measure raised the alert"]
    A -->|"no"| B{"A value for the measure shown?"}
    B -->|"yes"| S2["Reporting, no alert"]
    B -->|"no"| S3["No value<br/>folded group, never read as a zero"]
    S1 --> L["The list: the three groups in this order.<br/>The first two follow the order chosen, the third is by name"]
    S2 --> L
    S3 --> L
```

**Rules.**
- **The counters are the filters.** “All units”, “In alert”, “Reporting, no alert”, “No value”: the last three always add up to the first. A click on a counter keeps only its units.
- **An alert counts, whatever its measure.** A unit in alert on another measure stays in “In alert”, and its line reads “no value”. The group's heading adds “over the threshold” only if every unit in alert is past the threshold of the measure shown.
- **No value is not zero.** A unit that reports nothing for the measure is never put in the ranking: it goes into the folded group, which opens on a click and says that the unit may report another measure. A real zero is a value.
- **The colour comes from the alert rule.** A dot is red exactly when the rule that watches the measure would fire on the unit, yellow within 15% of the threshold, green short of it, grey when the measure has no threshold or the unit has no value. The rule read is the one for the unit's kind, as the alert evaluator does (D5).
- **The order.** Highest to lowest, the reverse, or by name. A unit with no value comes last in both directions: it is not the lowest, it is unknown.
- **The search** looks at the name and the code, without regard to capitals or accents. It opens the folded group when that group holds a result.
- **The bar** has one scale for the whole list, from zero to the largest figure, rounded. It does not change when you filter or search: two bars compare only on the same scale. A tick marks the unit's threshold.
- **A name is never cut.** If it is long, it runs onto two lines.
- **The kind of unit** (**Kind** menu) appears only if the twin has more than one. It narrows the list and the counters to that kind.

## When the twin has a hierarchy

If units contain other units, “All units” shows the top of the hierarchy, folded. A click on a unit unfolds what it contains; a second click on the unit you are reading folds it back.

- The value of a unit counts everything under it: that is the twin's own calculation, not a sum made by the page.
- A folded unit says how many units under it are in alert (“2 in alert below”). A closed branch does not hide an alert.
- Siblings are ranked in the order chosen.
- A counter other than “All units” gives a flat list again: a filter shows units, not branches.
- A search opens the path to each result and hides the rest.

## The tiles

The **Tiles** view draws one square per unit that has a value, to see the whole network at a glance. The colour has three steps past the threshold, by distance: up to 20% of the threshold, from 20 to 60%, more than 60%. A square close to the threshold is yellow, the others are neutral.

- When every unit has the same threshold, the legend writes its figures (“over 160%”, “over 120%”, “over the threshold, 100%”). When thresholds differ from one kind to another, it can only say the distance.
- With no threshold on the measure, the squares carry no colour, and the page says so.
- Units with no value are not drawn, and the page writes how many.

## The unit's sheet

It sits beside the list, and moves under it on a narrow screen. A click on another line replaces it: you compare without closing anything.

From top to bottom: the name, where the unit stands against its threshold, its value, the rule in words (“alert when over 100%”) and the age of that value; the history of that value over 48 hours; the age of the unit's oldest source and the number of linked objects; the open alerts, each with the age of its value; the other measures the unit reports; what it contains, by type; its exchanges with other units; the rule's recommendation.

- **Three ages, each one named.** Under the value: “This value was read 14m ago”, the age of what the measure shown reads. In each alert: “value read 14 min ago”, the age of the value that raised it, in the words of the banner. In the “Oldest source” box: the age of the whole unit, the oldest of all its sources, which answers “is everything I see here up to date?”. A unit that receives a stretcher census and an air quality reading can show 14 minutes for its occupancy and 2 hours for its oldest source: both are right ([Algorithms](/docs/product/algorithms), D7).
- **An age says what it is worth.** When it is a floor or it is unknown, the sheet writes why, in full, and says whether it is about the measure or the unit.
- **A value the twin did not date gets no sentence.** That is the case of the four counts every twin has: the sheet does not lend them the unit's age under another name.
- **Every figure of the list has its age.** “Also reports” writes once the age its values share (“Values read 27m ago.”). A value read at another hour carries its own on its line, and a figure of the day before says when it was published.
- **The change since the reading before.** Under the value, one sentence: “Up 6 pts since the reading of 16:45.”, “No change since the reading of 16:45.”, or that no earlier reading was kept. The “Also reports” list gives the same change for every other measure and says once the hour it is counted from; a change counted from another hour carries its own. The change is counted by the server, on the readings kept ([Algorithms](/docs/product/algorithms), D11). It has no colour: more is not always worse.
- **A figure of the day before does not have the age of the last hour.** A measure whose value describes the day before, such as an average length of stay republished every hour, is written “Yesterday's average, published 14m ago”. Its mean follows: “30-day average”, or “Average over 12 days kept” while the history is younger than thirty days (D7, D11).
- **A withheld value says why.** A measure that has something to read and gives nothing writes it: several units under this one each publish their own average, and averages are not averaged again; or its source published no figure in the latest reading. It is neither a zero nor a feed that stopped (D6).
- **Where the figures come from.** “About these figures” prints what the organisation wrote on the object types the measures read: the source, its licence, its limits. The text is set in the ontology, on the type; no screen names a source.
- **The history of the value shown.** The twin writes its measures down every five minutes, when they change ([Algorithms](/docs/product/algorithms), D11). The sheet shows the last 48 hours of them: a staircase line, where each value holds until the next reading, the lowest and the highest written like the value above, and the date of the first reading kept (“The first reading of this value was kept 3 h ago. Nothing earlier is known.”). The line breaks where the measure had no value. A reading caught up afterwards from a kept copy of the source ([Algorithms](/docs/product/algorithms), D12) is drawn like the others and said apart (“2 of these 3 readings were caught up afterwards from kept copies of the source: the twin did not show them at the time.”); when the history goes back to such a copy, the sheet writes it (“The oldest reading comes from a copy of the source kept 92 d ago, caught up afterwards.”). As long as no reading is kept, the sheet writes so instead of drawing an empty chart. The counts every twin has are not kept, and the sheet says so. A history that cannot be read takes nothing away from the rest of the sheet.
- **An alert is handled from here.** “Open the situation” opens its situation card, “Acknowledge” acknowledges it. A unit with no alert keeps a link to its situation card.
- **“Ask the analyst”** opens the analyst with this unit: the question is about it.
- **Two readings.** The name, the value and the bar come from the list, and are on screen at the click. The rest is read for this unit alone, and read again at each new reading of the twin; meanwhile, the sheet writes “Reading this unit…”. It never shows one unit's alerts under another's name.
- **A link leads to a unit.** An alert or a signal opens the page with `?unit=`: the unit is chosen on arrival, and its line is brought on screen, the branch unfolded or the group opened if need be. If the project does not have that unit, the sheet says so.

## The other controls

- **Measures**: define what the twin measures. A measure can be a duration (“Duration”, written “5 h 59”), and the `only` aggregate takes the value of the one object that carries it, never averaging averages. **Alert thresholds**: a link to the Rules page of the ontology, where the thresholds that raise an alert are set (see below). The Units page reads the rules again when it opens: they are what colours the list. An alert raised ahead is read on the Network page, not on this one ([Algorithms](/docs/product/algorithms), A20). **Live metrics**: the project's counts, live.
- The chip says how the list keeps up to date. “Connecting”: the stream has been asked for, nothing has arrived through it yet. “Live stream”: the stream has delivered a reading, and the list follows the twin continuously. “Polling”: the stream failed six times in a row, and the list is read again every five seconds. The page writes “Live stream” only after a first piece of data received through the stream, never on the mere request.
- “Seed demo” is offered only on a project with no unit.

## The alert rules, under Ontology › Rules

The rules that raise an alert are no longer set in a dialog of the Units page. They have their own page, **Rules**, under Ontology (`/studio/manager?view=rules`): a rule declares something about what the twin measures, so it sits with the object types, the action types and the functions.

- **On the left, the list**, “When to raise an alert”, with the number of rules. Each rule is a card, named the way one says it: “Occupation des civières over 100”. Its severity is a tag, in the colour of the alerts of that severity. A rule that looks at a forecast carries a violet tag: “Also ahead” if it also looks at the measure, “Ahead only” otherwise. The line below says on which object type its measure is read, which kind of unit it is limited to, what it looks at, and what it lists when it raises an alert: “On Installation · as measured, and 6 hours ahead on a shown forecast · lists every action that fits”, or “lists only 2 actions” when it names some. A rule that names some writes them below, by name: “Listed when it raises an alert: Send ambulances elsewhere, Open overflow stretchers.” A key whose action type is no longer declared is said apart (“No longer declared”), and the card warns when none of the actions named is declared any more: its alerts then list nothing to do.
- **Where its alert leads.** A rule that looks at the measure says under which signal type its alert reaches Response, or warns that it reaches nobody when no signal type claims its measure. A rule that only looks ahead raises no signal: the card speaks of signals only if the rule raised some, back when it looked at the measure.
- **What became of its signals**: how many raised, open, closed, and the share of false positives among the closed ([Algorithms](/docs/product/algorithms), D5).
- **What became of its alerts raised ahead**, apart, under the signals, and marked “forecasts, counted apart”: how many raised, open, dismissed, ended, then why the ended ones ended (“2 ended when the measure passed the threshold itself.”). No share of false positives is drawn from them: an alert that ended because the forecast no longer passed the threshold is not called a false alarm, since nothing says whether the forecast was wrong or whether something was done in time. A rule that looks ahead and raised none says so; a rule that no longer looks ahead keeps its count ([Algorithms](/docs/product/algorithms), A20).
- **What a rule that looks ahead sets off**, in five steps, under the list: a shown model's forecast passes the threshold with the notice asked for; an alert opens on the Network page, marked as raised ahead; the action types that apply to the site are read, or only those the rule names; each is counted on the forecast; a person compares and records a decision. Nothing is applied on its own.
- **On the right, the form** of the rule picked, or of a new rule, in four parts. “When”: the measure, the comparison in words (“over”, “at or over”, “under”, “at or under”, “equal to”), the threshold, and the kind of unit. “Looked at”: the measure as read, a shown model's forecast with a notice in hours, from 1 to 336, or both; a rule looks at one of the two at least. “Then”: the severity of the alert, its message and its recommendation. “The actions to list”: every action type that applies at the site (“Every action that applies at the site”), or only those ticked among the project's action types (“Only these actions”), one at least and 24 at most. A type switched off is marked as not listed; a key that names nothing any more stays ticked, so that it can be removed. The form says it again: the rule lists, it applies nothing, and the figure of an action is the same whether or not it is listed. On the Network page, the detail of the alert then lists only those actions, and says so ([Algorithms](/docs/product/algorithms), D5 and D10). Below, the wiring of a measured alert to a signal type is read and fixed on the spot.

A rule is deleted from its card, after a confirmation: the measured alerts it opened stay, those it raised ahead go with it.

## What an object type carries, under Ontology › Object types

Two pages each said half of a type: Ontology › Properties listed its properties, and the measures read on it were set from the Units page. Under the list of types (`/studio/manager?view=objectTypes`), the open type now has both in one place. A click on a row opens the type under the list, without leaving the page, and the row of the open type is marked; the first type is open on arrival. The number of objects of a type, in its row, leads to the list of its objects.

- **One table, “What Installation carries”.** First the properties of the type, then the measures read on it, retired ones left out. Four columns: the name; where the value comes from; the unit; what forecasts it.
- **Where the value comes from**, by a tag and a sentence. “Property”: kept on each object, with its type. “Measured”: a measure that reads one property alone, as is (“property civieres_occupees”). “Computed”: a measure that is divided, summed, counted or averaged (“property civieres_occupees ÷ property civieres_fonctionnelles”). The sentence is written from the definition of the measure; nothing in it is guessed.
- **What forecasts it**, in the “Ahead” column: every forecast model imported on that measure, with its state as the Models page says it (“Chronos-2 · shown”, “on trial, not shown”, “tried on the past”). A shown model is written in the colour of what comes out of a model.
- **Beside it, “What rests on this type”**: what changing the type would touch. “Fed by”, the pipelines that write objects of the type, with their state (“pipeline · live”), then the datasets mapped onto the type, each with the sync that refreshes it, its state and its pace (“active · every hour”); with no sync, the line says “No sync refreshes it.”. “Acted on by”, at the bottom, the action types whose size is counted in one of its measures, with their delay, those that are switched off marked “(off)”. “Forecast by”, the models and the measure each one forecasts. “Watched by”, the alert rules set on one of its measures, with what they look at (“as measured only”, “6 hours ahead on a shown forecast”) and the kind of unit when the rule names one. “Read by”, the functions that read the type or one of its measures, those that are switched off marked “(off)”.
- **A list that could not be read is named.** “Could not be read.” in place of the line, and a sentence under the table when it is the measures or the models: an empty line means “nothing”, never “unknown”.

What this view does not say yet: which sync feeds a property, and which action types apply to the type. Neither can be read today from the definition of a type.

**Code.** `frontend/app/studio/manager/type-rests.ts` (`carriedBy`, `restsOn`, `originOf`, `selectorText`, `modelSaid`), `TypeCarries.tsx`, `ManagerView.tsx` (the `objectTypes` view). **Tests.** `type-rests.test.ts`, `TypeCarries.test.tsx`.

## Limits

- The ranking is on one measure at a time.
- The list and the tiles show the present state. The history is on the sheet, for the value shown only and over 48 hours. It starts the day the twin started writing its measures down, or at the oldest copy of the source that was caught up since: nothing earlier is known.
- The list and the tiles do not show the age of each value: it is read on the unit's sheet. The “age of the data” measure of the Measure menu is the age of the whole unit.
- A date with no hour gives an age to the day: it can be too large by a day at most, never too small.
- The measure and the kind chosen are kept per project, in the browser. The order, the view and the search are not.
- The change and the mean come from the readings kept: nothing is said of before the first one, and a mean writes how many days it rests on.

**Code.** `frontend/app/studio/live/units-list.ts` (states, counters, order, search, hierarchy, scale, colours, with no screen), `UnitsBoard.tsx` (the two bands, the list, the tiles), `UnitSheet.tsx` (the sheet), `unit-history.ts` (the history of a value, with no screen), `unit-trends.ts` (the change, the mean and the sheet's sentences, with no screen), `UnitsView.tsx` (the readings: tree, measures, thresholds, detail, history); `twinMetricNumber` in `frontend/app/studio/twin-ui.ts`; `bandFor` in `frontend/app/studio/command/site-metric.ts`; `useOpenAnalyst` in `frontend/app/studio/AnalystDock.tsx`. **Tests.** `units-list.test.ts`, `unit-history.test.ts`, `unit-trends.test.ts`, `UnitsBoard.test.tsx`, `UnitSheet.test.tsx`, `UnitsView.test.tsx`, `twin-ui.test.ts`, `AnalystDock.test.tsx`.
