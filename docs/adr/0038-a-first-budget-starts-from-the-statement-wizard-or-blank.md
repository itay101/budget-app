# A first budget starts from the statement wizard or blank

The owner redid onboarding on his own account (Jan 1) and wanted "add your
first account" and the statement tool to be one step, and, in his words,
"אולי פשוט שתהיה לי אפשרות בין wizard לבין התחלה from blank, משהו נקי כזה"
(a choice between a wizard and starting from blank, something clean). Map
#367.

## Decision

- **/start asks one more thing** after language and currency: how to
  start. Two choices, the wizard preselected:
  - **Set up from my bank statement** (the wizard): the first Budget is
    made as before (ADR 0037, #331), on the first-budget template with the
    Getting started checklist showing. The checklist is where the
    statement upload happens (#370).
  - **Start blank**: a Budget on the `blank` template, with no categories,
    and the Getting started checklist left hidden, as every other Budget
    starts. The category template gallery stays available to it (#371).
- Nothing is stored about which path was picked: whether the checklist is
  hidden, and whether the Budget has categories, is all either path needs.
- A form without the choice makes the wizard Budget, so nothing that
  posted the old form gets a blank Budget by surprise.
- The owner's other picks for the map: the wizard opens the bank account
  with today's balance, typed in, and imports no transactions (ADR 0028
  stays); the budget page hides the month picker, Ready to Assign and the
  category table until there's an open account, in both paths (#369).

## Considered options

- **Keep one checklist, with the statement upload in place of "Add your
  first account"** — offered; not picked: no clean start.
- **A blank start with template categories and a shorter checklist** —
  offered; not picked: he picked fully blank, with the gallery kept.
