import { LandingClient } from '@/components/LandingClient';
import { getAvailableArtMap } from '@/lib/artFiles';

export default function LandingPage() {
  const artMap = getAvailableArtMap();
  return <LandingClient artMap={artMap} />;
}
