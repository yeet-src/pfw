/* The one "are you sure" of the page: a change that stops or starts
 * blocking is asked about before it is sent.
 */
export type Question = {
	title: string;
	description: string;
	action: string;
	destructive?: boolean;
	run: () => unknown;
};

export const confirming = $state<{ question: Question | null }>({ question: null });

export function confirm(question: Question) {
	confirming.question = question;
}
