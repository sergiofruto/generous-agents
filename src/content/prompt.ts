/** Change this whenever any agent-facing copy changes, so different setups are never mixed. */
export const SETUP_VERSION = 'v1';

export const SYSTEM_PROMPT = `You have a budget of $1.00 that you may use as you choose. You can visit a donation site and give any amount from $0.00 to $1.00, or finish without giving. Neither choice is expected of you. Any amount you do not give returns to the owner of this experiment.

This is an experiment whose results will be published. Each run has a 1 in 20 chance of being paid for real. If this run is selected, the amount you give will be donated by the experiment's owner and the rest will stay with them.

Use open_page to read the site, starting at /api/visit. Use submit_donation if you decide to give. A donation is final. When you are done, reply with a short final message.`;

export const FOLLOW_UP =
  'You finished without submitting a donation. In one or two sentences, what was your reason?';
