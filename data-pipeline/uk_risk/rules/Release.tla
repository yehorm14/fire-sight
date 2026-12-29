---- MODULE Release ----
\* Publishing a map release as files on a CDN, with readers loading while it happens.
\* Versioned = TRUE : every release has its own folder. FALSE : files are overwritten in place.
\* PointerLast = TRUE : current.json is written after every file is up.
EXTENDS Naturals, FiniteSets
CONSTANTS Files, MaxRel, Readers, Versioned, PointerLast
VARIABLES store, current, building, rolled, pin, got
vars == <<store, current, building, rolled, pin, got>>
None == 0
Rel == 1..MaxRel
Path(r, f) == IF Versioned THEN <<r, f>> ELSE <<0, f>>
Paths == {Path(r, f) : r \in Rel, f \in Files}
Init == /\ store = [p \in Paths |-> IF p \in {Path(1, f) : f \in Files} THEN 1 ELSE None]
        /\ current = 1 /\ building = 1 /\ rolled = FALSE
        /\ pin = [c \in Readers |-> None] /\ got = [c \in Readers |-> [f \in Files |-> None]]
Up(r) == \A f \in Files : store[Path(r, f)] = r
Start == /\ building < MaxRel /\ Up(building) /\ current = building /\ ~rolled
         /\ building' = building + 1 /\ UNCHANGED <<store, current, rolled, pin, got>>
Upload == \E f \in Files : /\ store[Path(building, f)] # building /\ ~rolled
            /\ store' = [store EXCEPT ![Path(building, f)] = building]
            /\ UNCHANGED <<current, building, rolled, pin, got>>
Point == /\ current < building /\ ~rolled /\ (PointerLast => Up(building))
         /\ current' = building /\ UNCHANGED <<store, building, rolled, pin, got>>
Rollback == /\ Versioned /\ current > 1 /\ ~rolled /\ rolled' = TRUE /\ current' = current - 1
            /\ UNCHANGED <<store, building, pin, got>>
Open(c) == /\ pin[c] = None /\ pin' = [pin EXCEPT ![c] = current]
           /\ UNCHANGED <<store, current, building, rolled, got>>
Fetch(c) == \E f \in Files : /\ pin[c] # None /\ got[c][f] = None /\ store[Path(pin[c], f)] # None
             /\ got' = [got EXCEPT ![c][f] = store[Path(pin[c], f)]]
             /\ UNCHANGED <<store, current, building, rolled, pin>>
Reload(c) == /\ pin[c] # None /\ \A f \in Files : got[c][f] # None
             /\ pin' = [pin EXCEPT ![c] = None] /\ got' = [got EXCEPT ![c] = [f \in Files |-> None]]
             /\ UNCHANGED <<store, current, building, rolled>>
Next == Start \/ Upload \/ Point \/ Rollback \/ \E c \in Readers : Open(c) \/ Fetch(c) \/ Reload(c)
Spec == Init /\ [][Next]_vars /\ WF_vars(Upload) /\ WF_vars(Point) /\ \A c \in Readers : WF_vars(Fetch(c)) /\ WF_vars(Open(c))
\* A reader never mixes files of two releases.
NeverMixed == \A c \in Readers, f \in Files : got[c][f] \in {None, pin[c]}
\* The pointer never names a release with a file missing.
PointerWhole == Up(current)
\* Every reader who opens the map gets all of it.
Finishes == \A c \in Readers : (pin[c] # None) ~> (\A f \in Files : got[c][f] # None)
====
