import { searchFaqsForCaller } from '../services/faqSearch.service.js';

export async function searchFaqsHandler({ caller, args }) {
  const results = searchFaqsForCaller(args.query, caller.role);
  return { results };
}
