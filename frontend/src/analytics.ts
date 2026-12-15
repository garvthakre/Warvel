import { track } from '@vercel/analytics';
import type { Side } from './config';
import type { DraftPicker, MatchOutcome, RoundOutcome } from './game';

export type AnalyticsEvent =
  | { name: 'landing_view' }
  | { name: 'side_selected'; props: { side: Side } }
  | { name: 'play_clicked'; props: { side: Side } }
  | { name: 'vote_committed'; props: { side: Side } }
  | { name: 'match_started'; props: { side: Side } }
  | { name: 'draft_pick'; props: { pair: number; picker: DraftPicker } }
  | { name: 'battle_round'; props: { round: number; result: RoundOutcome } }
  | {
      name: 'match_completed';
      props: { side: Side; result: MatchOutcome; rounds_won: number };
    }
  | {
      name: 'share_clicked';
      props: {
        method: 'native' | 'copy' | 'card_png_native' | 'card_png_download';
      };
    }
  | { name: 'play_again' };

export function trackEvent(event: AnalyticsEvent): void {
  try {
    if ('props' in event) {
      track(event.name, event.props);
    } else {
      track(event.name);
    }
  } catch {
    // Analytics must never interrupt gameplay
  }
}
