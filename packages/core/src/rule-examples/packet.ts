import type { RuleExample, RuleId } from '../rules.js';

export const packetExamples = {
  'packet-no-fields': {
    incorrect: `packet-beta
    title UDP header`,
    correct: `packet-beta
    title UDP header
    0-15: "Source port"
    16-31: "Destination port"
    32-47: "Length"
    48-63: "Checksum"`,
  },
  'packet-empty-labels': {
    incorrect: `packet-beta
    title UDP header
    0-15: "Source port"
    16-31: ""
    32-47: "Length"
    48-63: "Checksum"`,
    correct: `packet-beta
    title UDP header
    0-15: "Source port"
    16-31: "Destination port"
    32-47: "Length"
    48-63: "Checksum"`,
  },
} satisfies Partial<Record<RuleId, RuleExample>>;
