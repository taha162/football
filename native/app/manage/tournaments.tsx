import { Redirect } from "expo-router";

/** The site's /manage/tournaments: the tournaments screen, on «بطولاتي». */
export default function ManageTournaments() {
  return <Redirect href={{ pathname: "/tournaments", params: { scope: "mine" } }} />;
}
