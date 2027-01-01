# A blank budget can take a template from the gallery

The owner picked a fully blank start (ADR 0038), "1 אבל שתהיה אפשרות
הגלרייה של הקטגוריות זמינה עדיין" (but with the category gallery still
available). Map #367, #371.

## Decision

- **A budget with no categories of its own** shows, in place of the
  category table's empty line, "No categories yet" and **Choose from the
  gallery**. The gallery is the same one a new budget starts from
  (`TemplateGalleryDialog`, #212), without Start Blank.
- Picking a template seeds its groups and categories into the budget, in
  the language the gallery showed them in, audited like a new budget's
  seed (ADR 0002). Owners and Collaborators can, as they can add groups.
- **Only a budget with no ordinary category group takes one**: a template
  is never mixed into categories someone built. The Credit Card Payments
  group and Inflow don't count, so a blank budget with a card open still
  gets the gallery.
- The table, and so the gallery, shows once the budget has an account
  (#369).

## Considered options

- **Add a template to any budget, merging by name** — not offered: it
  mixes sets, and the statement tool's review already adds categories by
  name (ADR 0031).
