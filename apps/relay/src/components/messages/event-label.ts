const LABELS = new Map([
  ["Send", "Sent"],
  ["Delivery", "Delivered"],
  ["Open", "Opened"],
  ["Click", "Clicked"],
  ["Bounce", "Bounced"],
  ["Complaint", "Marked as spam"],
  ["DeliveryDelay", "Delayed"],
  ["Reject", "Rejected"],
  ["RenderingFailure", "Could not be built"],
]);

export const eventLabel = (type: string): string => LABELS.get(type) ?? type;
