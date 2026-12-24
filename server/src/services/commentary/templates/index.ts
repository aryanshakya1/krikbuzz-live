import type { CommentaryCategory, CommentaryTemplate } from '../commentary.types.js';
import { BOUNDARY_TEMPLATES } from './boundary.js';
import { DOT_BALL_TEMPLATES } from './dotBall.js';
import { DOUBLE_TEMPLATES } from './double.js';
import { FREE_HIT_TEMPLATES } from './freeHit.js';
import { MILESTONE_TEMPLATES } from './milestones.js';
import { NO_BALL_TEMPLATES } from './noBall.js';
import { SINGLE_TEMPLATES } from './single.js';
import { SIX_TEMPLATES } from './six.js';
import { TRIPLE_TEMPLATES } from './triple.js';
import { WICKET_TEMPLATES } from './wicket.js';
import { WIDE_TEMPLATES } from './wide.js';

export const TEMPLATES_BY_CATEGORY: Record<CommentaryCategory, CommentaryTemplate[]> = {
  dot: DOT_BALL_TEMPLATES,
  single: SINGLE_TEMPLATES,
  double: DOUBLE_TEMPLATES,
  triple: TRIPLE_TEMPLATES,
  four: BOUNDARY_TEMPLATES,
  six: SIX_TEMPLATES,
  wicket: WICKET_TEMPLATES,
  wide: WIDE_TEMPLATES,
  no_ball: NO_BALL_TEMPLATES,
  free_hit: FREE_HIT_TEMPLATES,
  milestone: MILESTONE_TEMPLATES,
};

export const ALL_COMMENTARY_TEMPLATES: CommentaryTemplate[] = [
  ...DOT_BALL_TEMPLATES,
  ...SINGLE_TEMPLATES,
  ...DOUBLE_TEMPLATES,
  ...TRIPLE_TEMPLATES,
  ...BOUNDARY_TEMPLATES,
  ...SIX_TEMPLATES,
  ...WICKET_TEMPLATES,
  ...WIDE_TEMPLATES,
  ...NO_BALL_TEMPLATES,
  ...FREE_HIT_TEMPLATES,
  ...MILESTONE_TEMPLATES,
];
