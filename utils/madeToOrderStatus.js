export const FLOW = [
  "NEW ORDER PLACED",
  "50% ADVANCE PAID",
  "PRODUCT READY",
  "FULL PAYMENT RECEIVED",
  "OUT FOR DELIVERY",
  "DELIVERED",
];

export const MTO_ALL = [...FLOW, "CANCELLED"];

// old values already saved in the DB, mapped to the closest new status
export const LEGACY = {
  NEW: "NEW ORDER PLACED",
  PROCESSING: "NEW ORDER PLACED",
  CONFIRMED: "50% ADVANCE PAID",
  "READY TO SHIP": "PRODUCT READY",
  SHIPPED: "OUT FOR DELIVERY",
};

// "NEW ORDER PLACED" also matches old saved names (NEW, PROCESSING), so old orders still appear in the filter.
// Values that are not new made-to-order names (NEW, PROCESSING, SHIPPED, DELIVERED...) pass through unchanged.
export const expandStatusFilter = (statusStr = "") =>
    statusStr.split(",").flatMap((s) => {
        const legacy = Object.entries(LEGACY)
            .filter(([, mapped]) => mapped === s)
            .map(([old]) => old);
        return [s, ...legacy];
    });

export const normalize = (name) => LEGACY[name] || name;

// last status entry of a product's status array (legacy names mapped)
export const latestName = (statusArr) => normalize(statusArr?.at?.(-1)?.name);

// new statuses that ready-to-ship orders never use (DELIVERED is shared by both flows)
export const isMtoOnlyStatus = (status) => MTO_ALL.includes(status) && status !== "DELIVERED";