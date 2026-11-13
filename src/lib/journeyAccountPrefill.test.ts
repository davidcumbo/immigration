import { describe, expect, it } from "vitest";
import { journeyBlanksFromAccount, profileReadinessPercent } from "./journeyAccountPrefill";

describe("journey blanks from the account profile", () => {
  it("copies only the empty travel fields the account already has", () => {
    expect(journeyBlanksFromAccount(
      { destination_country: "Portugal", full_name: "" },
      {
        full_name: "Dav Cumbo",
        birth_date: "1990-04-02T00:00:00Z",
        origin_country: "Angola",
        destination_country: "França",
        country: "Congo",
        current_city: "Cabinda",
        profession: "Consultor",
        interests: ["interestStudy"],
      },
    )).toEqual({
      full_name: "Dav Cumbo",
      date_of_birth: "1990-04-02",
      origin_country: "Angola",
      current_country: "Congo",
      current_city: "Cabinda",
      current_job_title: "Consultor",
    });
  });

  it("counts interests, languages and the bio toward readiness", () => {
    const bare = profileReadinessPercent(null, null);
    const withAccount = profileReadinessPercent(null, {
      full_name: "Dav",
      interests: ["interestStudy"],
      spoken_languages: ["Português"],
      bio: "A viver em Cabinda.",
    });
    expect(withAccount).toBeGreaterThan(bare);
  });
});
