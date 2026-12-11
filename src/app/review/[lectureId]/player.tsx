"use client";

import { createContext, useContext } from "react";

export type Player = {
  readonly hasAudio: boolean;
  currentTime(): number | null;
  playFrom(seconds: number): void;
  togglePlay(): void;
};

export const PlayerContext = createContext<Player>({
  hasAudio: false,
  currentTime: () => null,
  playFrom: () => {},
  togglePlay: () => {},
});

export function usePlayer(): Player {
  return useContext(PlayerContext);
}
