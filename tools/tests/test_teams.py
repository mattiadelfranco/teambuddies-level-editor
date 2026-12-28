"""The teams of a level (tb_teams.py): how many players, the sides and the endings they need. No disc needed."""
import os
import sys
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.join(ROOT, "tools"))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tb_mission  # noqa: E402
import tb_teams  # noqa: E402
from test_mission_script import EMPTY, rule, sensor, test  # noqa: E402

WIN = {"t": 5, "conds": [1], "teams": None, "unlocks": [], "missions": [], "loseMsg": 255, "winMsg": 255,
       "screen": 255, "unread": [255, 0]}


def script(*more):
    """a Death Match: a clock with a rule on it, then "one team left, it wins" """
    return tb_mission.from_model({"timeLimit": -1000, "hudSensor": 1, "hudTotal": 0, "powerUps": 1, "start": [2],
                                  "records": [
        test(1, 0, 5000), test(0, 0, 1), test(1, 17), sensor(0, 0, teams=[[t, 0] for t in range(4)]), sensor(1, 5),
        rule(conds=[0], objs=[[1, 1]], strengths=[[1, 3]]), dict(WIN), *more]}, EMPTY)


def endings(ms):
    """[(winners, counted teams, how many of them left)]"""
    m = tb_mission.to_model(ms)
    conds, sensors = ([r for r in m["records"] if r["t"] == t] for t in (4, 3))
    out = []
    for i in tb_teams.last_standing(m):
        cs = [conds[c] for c in m["records"][i]["conds"]]
        out.append((m["records"][i]["teams"], sorted(t for c in cs for t, _ in sensors[c["a"]]["teams"]), cs[0]["value"]))
    return out


class SidesTest(unittest.TestCase):
    def test_each_side_wins_when_the_others_are_gone(self):
        ms = tb_teams.set_sides(script(), [0, 1, 0, 1], 4)
        self.assertEqual(endings(ms), [([0, 2], [1, 3], 0), ([1, 3], [0, 2], 0)])
        self.assertEqual(tb_teams.get_sides(ms, 4), [0, 1, 0, 1])
        self.assertEqual(tb_mission.get_relations(ms, 4)[0], {"nemici": [1, 3], "alleati": [2]})

    def test_six_teams_and_one_against_five(self):
        ms = tb_teams.set_sides(script(), [0, 1, 1, 1, 1, 1], 6)
        self.assertEqual(endings(ms), [([0], [1, 2, 3, 4, 5], 0), ([1, 2, 3, 4, 5], [0], 0)])
        self.assertEqual(tb_teams.get_sides(ms, 6), [0, 1, 1, 1, 1, 1])
        self.assertLessEqual(max(len(r["teams"] or []) for r in tb_mission.to_model(ms)["records"] if r["t"] == 3), 4)
        ms = tb_teams.set_sides(tb_teams.set_sides(ms, [0, 1, 2, 0, 1, 2], 6), None, 6)
        self.assertEqual(endings(ms), [(None, [0, 1, 2, 3], 1)])
        self.assertEqual(len(ms["records"]), len(tb_teams.set_sides(tb_teams.set_sides(script(), [0, 0, 1, 1, 2, 2], 6), None, 6)["records"]))

    def test_eight_teams_and_one_against_seven(self):
        for sides in ([0, 1] * 4, [0] + [1] * 7, [0, 1, 2, 3] * 2):
            ms = tb_teams.set_sides(script(), sides, 8)
            self.assertEqual(endings(ms), [([t for t in range(8) if sides[t] == s], [t for t in range(8) if sides[t] != s], 0)
                                           for s in sorted(set(sides))])
            self.assertEqual(tb_teams.get_sides(ms, 8), sides)
            tb_mission.check_model(tb_mission.to_model(ms))

    def test_an_ending_with_unlocks_has_four_teams(self):
        with self.assertRaises(ValueError):
            script(dict(WIN, teams=[0, 1, 2, 3, 4], unlocks=[1]))

    def test_the_rest_of_the_script_keeps_its_meaning(self):
        m = tb_mission.to_model(tb_teams.set_sides(script(), [0, 0, 1], 3))
        conds, sensors = ([r for r in m["records"] if r["t"] == t] for t in (4, 3))
        r = next(r for r in m["records"] if r["t"] == 1)
        self.assertEqual(conds[r["conds"][0]]["value"], 5000)
        for i in (conds[r["conds"][0]]["a"], r["strengths"][0][0], m["hudSensor"], conds[m["start"][0]]["a"]):
            self.assertEqual(sensors[i]["mode"], 5)

    def test_changing_the_sides_does_not_pile_up_records(self):
        a = tb_teams.set_sides(script(), [0, 1, 1], 3)
        b = tb_teams.set_sides(tb_teams.set_sides(a, [0, 1, 0], 3), [0, 1, 1], 3)
        self.assertEqual(len(a["records"]), len(b["records"]))
        self.assertEqual(endings(a), endings(b))

    def test_without_sides_one_team_left_wins_again(self):
        ms = tb_teams.set_sides(tb_teams.set_sides(script(), [0, 1, 0, 1], 4), None, 4)
        self.assertEqual(endings(ms), [(None, [0, 1, 2, 3], 1)])
        self.assertIsNone(tb_teams.get_sides(ms, 4))

    def test_a_script_nobody_changes_stays_the_same(self):
        self.assertIs(tb_teams.set_sides(s := script(), None, 4), s)

    def test_a_goal_of_the_maker_stays(self):
        own = dict(WIN, conds=[0], teams=[0])   # team 1 wins when the clock says so
        m = tb_mission.to_model(tb_teams.set_sides(script(own), [0, 1, 0], 3))
        self.assertEqual(sum(r["t"] == 5 for r in m["records"]), 3)

    def test_no_death_match_only_the_lists(self):
        ms = script()
        m = tb_mission.to_model(ms)
        m["records"] = [r for r in m["records"] if r["t"] != 5]
        ms = tb_teams.set_sides(tb_mission.from_model(m, ms), [0, 1, 0, 1], 4)
        self.assertEqual(endings(ms), [])
        self.assertEqual(tb_teams.get_sides(ms, 4), [0, 1, 0, 1])

    def test_one_side_is_refused_and_one_way_lists_are_custom(self):
        with self.assertRaises(ValueError):
            tb_teams.set_sides(script(), [1, 1, 1], 3)
        ms = script({"t": 8, "team": 1, "flags": 1, "extra": 0, "stack": 0, "enemies": [0], "allies": [2]})
        self.assertEqual(tb_teams.get_sides(ms, 3), "custom")


class CountTest(unittest.TestCase):
    def test_players_are_the_teams_on_the_map(self):
        man = {"battles": [{"type": "deathmatch", "players": 4, "rules": 8}, {"type": "capture", "players": 6}]}
        tb_teams.set_count(man, 6, 3)
        self.assertEqual(man["battles"], [{"type": "deathmatch", "players": 3, "rules": 8},
                                          {"type": "capture", "players": 3}])

    def test_more_than_four_teams(self):
        man = {"battles": [{"type": "deathmatch", "players": 4}, {"type": "capture", "players": 6}]}
        self.assertEqual([b["players"] for b in tb_teams.set_count(man, 6, 5)["battles"]], [5, 5])
        self.assertEqual([b["players"] for b in tb_teams.set_count(man, 6, 12)["battles"]], [12, 12])
        self.assertEqual([b["players"] for b in tb_teams.set_count(man, 6, 13)["battles"]], [12, 12])

    def test_the_most_buddies_a_team(self):
        self.assertEqual([tb_teams.buddies(m) for m in ({}, {"buddies": 5}, {"buddies": 6}, {"buddies": 13}, {"buddies": "6"})],
                         [4, 5, 6, 4, 4])
        self.assertEqual(tb_teams.set_buddies({}, 6), {"buddies": 6})
        self.assertEqual(tb_teams.set_buddies({"buddies": 6}, 4), {})
        for bad in (3, 13, "5", None, True):
            with self.assertRaises(ValueError):
                tb_teams.set_buddies({}, bad)

    def test_goals_follow_their_team(self):
        ms = tb_mission.from_model({"timeLimit": 0, "hudSensor": -1, "hudTotal": 0, "powerUps": 1, "start": [],
                                    "records": [sensor(k, 6, owner=k, teams=[[k, 0]]) for k in range(4)]}, EMPTY)
        now = [r["owner"] for r in tb_mission.to_model(tb_teams.renumber_goals(ms, [2, 0, 1, 3]))["records"]]
        self.assertEqual(now, [1, 2, 0, 3])
        self.assertIs(tb_teams.renumber_goals(ms, [0, 1, 2, -1]), ms)

    def test_a_team_taken_away_leaves_no_goal_with_two_owners(self):
        self.assertEqual(sorted(tb_teams.new_numbers([0, 2, -1]).values()), [0, 1, 2, 3])


if __name__ == "__main__":
    unittest.main()
