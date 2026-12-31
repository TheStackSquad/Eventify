import { validateStep } from "@/components/create-events/stepValidation";

const check = (...tickets) => validateStep(3, { tickets });
const ok = { tierName: "GA", price: 5000, quantity: 10 };

describe("ticket step rules", () => {
  it("accepts a normal ticket", () => expect(check(ok)).toEqual({}));
  it("refuses an empty, free or too-cheap price", () => {
    ["", 0, 99].forEach((price) => expect(check({ ...ok, price }).ticket_0_price).toBeDefined());
  });
  it("needs a whole quantity of at least 1", () => {
    ["", 0, 1.5].forEach((quantity) => expect(check({ ...ok, quantity }).ticket_0_quantity).toBeDefined());
  });
  it("needs distinct names", () => expect(check(ok, { ...ok, tierName: "ga" }).ticket_1_tierName).toBeDefined());
  it("leaves a sold ticket's price alone but not its quantity below sales", () => {
    expect(check({ ...ok, price: 0, soldCount: 3 })).toEqual({});
    expect(check({ ...ok, quantity: 2, soldCount: 3 }).ticket_0_quantity).toBeDefined();
  });
});
