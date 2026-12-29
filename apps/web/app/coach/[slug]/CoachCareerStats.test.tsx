// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe,it,expect } from "vitest";
import CoachCareerStats from "./CoachCareerStats";
describe("career stats",()=>{it("shows results and win rate, not fake zeroes on failure",()=>{
  const {rerender}=render(<CoachCareerStats stats={null}/>);expect(screen.getByText(/momentanément indisponibles/)).toBeTruthy();
  rerender(<CoachCareerStats stats={{matchesPlayed:3,wins:1,draws:1,losses:1,touchdowns:2,casualties:0,rostersPlayed:1,onlineMatches:1,leagueMatches:1,cupMatches:1,winRate:33.3}}/>);
  expect(screen.getByText("33,3 %")).toBeTruthy();expect(screen.getByText("Victoires")).toBeTruthy();
});});
