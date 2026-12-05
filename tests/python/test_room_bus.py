import unittest
from room_bus import RoomBus


class TestRoomBus(unittest.TestCase):
    def test_create_join_sync_react_and_leave_handoff(self):
        bus = RoomBus()
        created = bus.create_room(
            host_name="Alice",
            playback={"title": "晴天", "artist": "周杰伦", "positionSec": 12.5, "isPlaying": True},
        )
        self.assertTrue(created["ok"])
        code = created["code"]
        host_id = created["clientId"]
        self.assertEqual(len(code), 6)
        self.assertEqual(created["role"], "host")

        joined = bus.join_room(code, member_name="Bob")
        self.assertTrue(joined["ok"])
        guest_id = joined["clientId"]
        self.assertEqual(joined["role"], "guest")
        self.assertEqual(len(joined["members"]), 2)

        # Guest cannot override host playback sync
        denied = bus.sync_playback(code, guest_id, {"title": "Hack", "positionSec": 99})
        self.assertFalse(denied["ok"])

        # Host updates playback position
        synced = bus.sync_playback(
            code,
            host_id,
            {"title": "晴天", "artist": "周杰伦", "positionSec": 45.2, "isPlaying": True},
        )
        self.assertTrue(synced["ok"])
        self.assertAlmostEqual(synced["playback"]["positionSec"], 45.2, places=1)

        # Reactions use monotonic seq filtering
        r1 = bus.push_reaction(code, guest_id, emoji="🔥", text="前奏无敌")
        self.assertTrue(r1["ok"])
        seq1 = r1["latestSeq"]

        st0 = bus.get_state(code, client_id=host_id, since_seq=0)
        self.assertEqual(len(st0["reactions"]), 1)
        self.assertEqual(st0["reactions"][0]["text"], "前奏无敌")

        st1 = bus.get_state(code, client_id=host_id, since_seq=seq1)
        self.assertEqual(len(st1["reactions"]), 0)

        # Host leaves -> Bob inherits host role automatically
        bus.leave_room(code, host_id)
        st_after = bus.get_state(code, client_id=guest_id, since_seq=seq1)
        self.assertTrue(st_after["ok"])
        self.assertEqual(st_after["role"], "host")
        self.assertEqual(len(st_after["members"]), 1)

        # Malformed/NaN floats never crash or produce invalid JSON (guest_id is now host)
        bad = bus.sync_playback(
            code,
            guest_id,
            {"title": "晴天", "positionSec": float("nan"), "durationSec": "invalid"},
        )
        self.assertTrue(bad["ok"])
        self.assertEqual(bad["playback"]["positionSec"], 0.0)
        self.assertEqual(bad["playback"]["durationSec"], 0.0)

        # Last member leaves -> room cleaned up
        bus.leave_room(code, guest_id)
        gone = bus.get_state(code, client_id=guest_id)
        self.assertFalse(gone["ok"])


if __name__ == "__main__":
    unittest.main()
