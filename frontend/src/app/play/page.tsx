import { PlayClient } from '@/components/PlayClient';
import { getAvailableArtMap, getAvailableResultMediaMap } from '@/lib/artFiles';

export default function PlayPage() {
  const artMap = getAvailableArtMap();
  const resultMediaMap = getAvailableResultMediaMap();
  return <PlayClient artMap={artMap} resultMediaMap={resultMediaMap} />;
}
