---
summary: "RFQ pricing, margin and royalty rules: margin on a known sell price (Settled), other formulas (Proposed), cost basis by Incoterm (FOB, mDDP, POE, WHSE)."
kind: living
status: current
read-when: changing RFQ price, margin or royalty calculations
---

# RFQ pricing, margin, and royalty rules

**Status:** Proposed

A section marked Settled overrides this. The margin on a known sell price is Settled.

## Business purpose

RFQ pricing answers three different business questions:

1. Given a buy cost and deductions, what sell price produces the required margin?
2. Given a buy cost and a proposed sell price, what margin does POP earn?
3. Given a sell price and target margin, what is the maximum allowable buy cost?

The first two are current behavior. The third is a defined business scenario but
is not currently built.

## Deductions and cost bases

**Settled, December 13, 2026 (owner statement, Albert Hazan, chat).** POP Creations
does not have "buyers." **Sourcing personnel** are responsible for all product
costs, including duty, freight, licensor royalty, customer dilution, and related
costing inputs.

Pricing must use the correct cost basis for the selected Incoterm and business
line. Royalty, dilution, logistics, duty, agent cost, and margin are distinct
inputs. A missing required licensed-product input must fail visibly; it must not
silently become zero.

The customer-side delivery terms determine POP's cost basis (where POP's delivery responsibility ends for each term: [`shipping-terms-and-delivery-responsibility.md`](shipping-terms-and-delivery-responsibility.md)):

| Term | POP's cost basis |
|---|---|
| FOB | Factory cost including sourcing-agent commission. The customer pays freight and duty. |
| mDDP | FOB cost including agent commission, duty percentage, and fixed duty amount. The customer pays freight. |
| POE | mDDP cost plus ocean freight. The customer picks up at the US port. |
| WHSE | POE cost plus warehouse delivery and handling. The customer picks up from POP's warehouse. |

The company uses 60 cubic metres as a full-container equivalent. Carton volume
per piece is carton length times width times height, divided by 1,000,000 to
convert cubic centimetres to cubic metres, then divided by case pack.

```text
cost including agent = factory FOB cost × (1 + agent percentage ÷ 100)
cost including duty = cost including agent × (1 + duty percentage ÷ 100) + fixed duty amount
freight per piece = (container cost ÷ 60) × carton volume per piece
warehouse cost per piece = (warehouse cost ÷ 60) × carton volume per piece
POE cost = cost including duty + freight per piece
WHSE cost = POE cost + warehouse cost per piece
```

Royalty, dilution, logistics load, and margin are simultaneous reductions from
the gross sell price. They are not applied one after another.

## Royalty rules

- Licensed products use the applicable licensed royalty percentage.
- Generic products have no royalty. Generic royalty is numeric zero, not a
  hidden or legacy input field.
- A legacy generic royalty value stored on an old row does not change the
  calculation. Generic pricing must still use zero.
- Royalty is part of the deduction calculation and must not be counted twice.
- Marvel artwork containing talent likeness carries two additional royalty percentage points.
  The likeness decision belongs to the specific Style Guide Asset file, not to the Character.
  See [`licensing-master-data.md`](licensing-master-data.md).

## Buyer Target and Buyer Margin

Buyer Target is a proposed sell price entered by an authorized business user.
Buyer Margin is calculated from that target and the applicable cost and
deduction inputs. Buyer Margin is an output, not a separately editable decision.

## Quote readiness and price history

An RFQ item may become Active only when the business has the information required to
request and compare a real quote: Tech Pack, Case Pack, RFQ Group, Quantity, Customer,
Description, Delivery Location, and License when the product is licensed. A blocked
transition must name every missing requirement.

The price sent to Sales must retain the duty and container-cost assumptions that were
in force when the price was set. Later cost changes must not make an old sales price look
as though it was calculated from the new assumptions.

### An expired factory price is not a response

**Settled by Albert Hazan, 2026-12-30:** "when a price on RFQ expires (6+ months old it goes grey) the 'res' column has to reflect that. expired prices should count as 0"

- A factory price expires when it is more than 6 calendar months old. A price from the same calendar day six months ago is still current.
- In the RFQ Res column, an expired factory price counts as 0 responses. The number of factories asked does not change.
- A factory with both an expired and a current price on the item counts once.
- How DesignFlow applies it (not part of the ruling): a price with no date is shown grey and also counts as 0, and fields locked by a factory price stay locked after it expires.

## RFQ Quantity may be written in words

**Status:** Settled (owner ruling, December 29, 2026, Q195).

Asked whether staff may keep writing words in the RFQ Quantity box, such as
"1200 * 4 designs", or must enter one plain number, Albert Hazan answered: "A", which
was "Keep words allowed, up to 255 characters."

- **Allowed:** a plain number, a number of designs ("1200 * 4 designs") or a range
  ("1000-1500").
- **Refused:** only text longer than 255 characters, or a negative number.
- Never convert existing words to a number, and never let the Quantity of an RFQ item
  block another change to it, such as choosing a factory.
- No price, cost, freight or margin is calculated from it. A new calculation that needs
  a plain number must handle items whose Quantity is words.

## RFQ freight, Case Pack, general FOB margin, and competitor retail

**Status:** Settled (owner ruling, December 29, 2026, Q30).

Asked how DesignFlow should validate and clean up legacy non-numeric values in four RFQ
fields — freight, competitor retail, Case Pack, and general FOB margin (`gen_fob_margin`)
— Albert Hazan answered:

> "Q30: freight field is used in calculations so clear out anything that is not a positive number and enforce that going forward. competitor retail does not appear in calculations so it doesn't have to strictly be a number. case pack: clear out any values that are not positive integers and enforce that going forward. for 'FOB margin' you mean because the % sign appears there? if so, just remove that character and leave the numerical characters there and add the % as a display character on your side and going forward enforce only positive numbers going in there"

- **Freight:** positive numbers (`> 0`) only. Freight is used in pricing calculations; clear
  any legacy value that is not a positive number and enforce positive numbers going forward.
- **Competitor retail:** free text is allowed. Competitor retail is not used in calculations,
  so it does not have to be strictly numeric.
- **Case Pack:** positive integers (`1, 2, 3, ...`) only. Clear any legacy value that is not
  a positive integer and enforce positive integers going forward.
- **General FOB margin:** positive numbers (`> 0`) only, stored without `%`. Strip the `%`
  character from legacy numeric values (leaving the numerical characters), display `%` as a
  formatting character on the frontend, and enforce positive numbers going forward.

## The RFQ Group column (unused)

**Status:** Settled (owner ruling, December 28, 2026).

Albert Hazan's words: "right now we're not using Group. hide it by default for everyone until we decide if/what to use it for."

- The RFQ grid column named `Group` is hidden by default for everyone, including
  people whose saved grid layout showed it. Anyone who has the column can still show
  it from the column list, and a layout they save afterwards keeps it shown.
- `RFQ Group` is a different column. It is in use and stays visible.
- Existing `Group` values stay stored. The ruling does not remove the column, make it
  read-only, or change any merchandise-group code.
- What `Group` will be used for, if anything, is undecided. Albert Hazan decides.

## Pricing scenarios

### Cost known, required margin known

```text
gross sell price = cost basis ÷
  (1 - royalty percentage ÷ 100 - dilution percentage ÷ 100
     - logistics percentage ÷ 100 - margin percentage ÷ 100)
```

### When deductions reach 100% or more

**Status:** Settled (owner ruling, December 29, 2026 — Q28).

Albert Hazan's words: "Blank the sell price out (matches the browser today) so staff notice and re-enter a valid margin or price. highlight the royalty, dilution, logistics, and margin fields in red and put a tooltip on them and the price fields that a price can't be calculated because those 4 fields add up to more than 100%"

- When `royalty + dilution + logistics load + margin >= 100%`, the calculated sell price is blanked out (`null`). It does not keep the stale previous sell price.
- The four deduction fields (royalty, dilution, logistics load, and margin) are highlighted in red.
- Those four fields and the sell price fields carry a tooltip explaining that a price cannot be calculated because those four fields add up to 100% or more.

### Sell price known, margin unknown

**Settled, December 23, 2026 (owner statement, Albert Hazan, chat).** Asked to confirm
the formula below with a licensed example, he answered: "that's how it works for
licensed products FOB. if it's not licensed, no royalty is deducted from the gross sell
price. if it's mDDP, duty is added to the factory fob price to get to our actual cost.
if it's POE then duty and freight are added to the factory price to get our cost."

- **Licensed:** deduct royalty. **Not licensed:** deduct no royalty.
- **FOB:** add neither duty nor freight to the cost. **mDDP:** add duty.
  **POE:** add duty and freight.

He did not address WHSE or agent commission; their treatment above is unchanged.

```text
net sell price = gross sell price ×
  (1 - royalty percentage ÷ 100 - dilution percentage ÷ 100
     - logistics percentage ÷ 100)

margin percentage =
  (net sell price - cost basis) ÷ gross sell price × 100
```

### Sell price and required margin known, maximum buy cost unknown

```text
maximum buy cost = gross sell price ×
  (1 - royalty percentage ÷ 100 - dilution percentage ÷ 100
     - logistics percentage ÷ 100 - margin percentage ÷ 100)
```

This third scenario is a proposed calculation and is not currently built into
the workflow.

## Duplicate factory rule

A factory may submit more than one quote for the same RFQ item when the offers
represent legitimate alternatives such as different price, quantity, or terms.
Staff must not add the same factory twice as though it were two different
factories. The first is a valid business event; the second is an accidental
duplicate relationship.

## Permissions

- A factory owns its quote. A contact is a person acting for that factory, not
  the owner of the quote.
- Vendors may update the quote fields they are authorized to supply.
- Vendors may not change the RFQ item's internal workflow status.

## Who may see factory prices

**Settled, December 19, 2026 (owner statement, Albert Hazan, chat):** "only
sourcing users can see factory prices."

- Sales may see an RFQ item's change history, without factory prices
  (Albert Hazan, December 18, 2026).
- A factory still sees the quote it owns (see [Permissions](#permissions)).
  It never sees another factory's (see [Factories never see each other](customers-contacts-and-organizations.md#factories-never-see-each-other)).
- Two named people outside sourcing also see them: Emma Li and Yuchen Zhou
  (Albert Hazan, December 19, 2026).
- Designers do not see them anywhere (Albert Hazan, December 19, 2026:
  "designers should not see prices").
- The Standardized Products screen does not send factory prices to designers or
  sales (Albert Hazan, December 19, 2026). Production staff still see them there.
- Production staff outside sourcing keep their current access on Standardized
  Products and the RFQ pricing screen, where the price column is hidden but the
  data still reaches the browser (Albert Hazan, December 20, 2026: "No, leave
  as is"). They do not get factory prices in change history.
- **Factory cost, settled December 21, 2026** (Albert Hazan: "yes to all three,
  include administrators for factory cost"). The factory cost on an order line and
  the item page's Standard Cost go only to sourcing, Emma Li, Yuchen Zhou and
  administrators. Designers, sales, factories and production staff outside sourcing
  do not get them. An order line's customer PO number and division are not costs
  and are not limited by this rule.
- Not yet confirmed by the owner: landed cost and the chosen factory are treated
  the same as the price.

## Detailed calculation reference

The [DesignFlow frontend RFQ reference](https://github.com/popcre/designflow-frontend/blob/develop/docs/rfq-math.md) records field names,
calculation helpers, screen behavior, and historical defects. It is implementation
evidence only. Except for sections marked Settled, the formulas and business meaning above remain Proposed until business approval is recorded here.
