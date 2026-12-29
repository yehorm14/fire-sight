------------------------------- MODULE Learn -------------------------------
(* The rules for letting a forecast model be replaced by a rival.              *)
(* Each period both write down their forecasts, the real fires arrive          *)
(* (sometimes in a broken file), and the gate decides. Models are numbered;    *)
(* 0 means no rival. uk_risk/learn.py has one function for each action.        *)
EXTENDS Naturals, FiniteSets
CONSTANTS Periods,     \* how many periods to explore
          Wins,        \* periods in a row a rival must win before it may go live
          CheckData,   \* TRUE: a file that fails its check is never learned from
          FreezeFirst, \* TRUE: forecasts are written down before the fires arrive
          AskOwner     \* TRUE: the owner has to say yes
VARIABLES t, phase, live, prev, rival, wins, frozen, data, okd, learned, peeked, asked, new
vars == <<t, phase, live, prev, rival, wins, frozen, data, okd, learned, peeked, asked, new>>
None == 0
Init == /\ t = 1 /\ phase = "forecast" /\ live = 1 /\ prev = 1 /\ rival = 2 /\ wins = 0
        /\ frozen = {} /\ data = "none" /\ okd = {1} /\ learned = {}
        /\ peeked = FALSE /\ asked = TRUE /\ new = 3
Freeze == /\ frozen = {}
          /\ phase = "forecast" \/ (~FreezeFirst /\ phase = "arrived")
          /\ frozen' = {live, rival} \ {None}
          /\ peeked' = (peeked \/ phase = "arrived")
          /\ UNCHANGED <<t, phase, live, prev, rival, wins, data, okd, learned, asked, new>>
Arrive == /\ phase = "forecast" /\ (FreezeFirst => frozen # {})
          /\ \E d \in {"good", "bad"} : data' = d
          /\ phase' = "arrived"
          /\ UNCHANGED <<t, live, prev, rival, wins, frozen, okd, learned, peeked, asked, new>>
Usable == ~CheckData \/ data = "good"
Score == /\ phase = "arrived" /\ frozen # {}
         /\ \/ Usable /\ rival # None /\ wins' = wins + 1   \* the rival was better on both measures
            \/ Usable /\ wins' = 0
            \/ ~Usable /\ wins' = wins                      \* file refused: nothing changes
         /\ learned' = IF Usable THEN learned \cup {data} ELSE learned
         /\ phase' = "scored"
         /\ UNCHANGED <<t, live, prev, rival, frozen, data, okd, peeked, asked, new>>
Switch == /\ phase = "scored" /\ rival # None /\ wins >= Wins
          /\ \E yes \in BOOLEAN :
               /\ asked' = (asked /\ (yes => AskOwner))
               /\ IF yes THEN prev' = live /\ live' = rival /\ okd' = okd \cup {rival}
                         ELSE UNCHANGED <<prev, live, okd>>
          /\ rival' = None /\ wins' = 0 /\ phase' = "decided"
          /\ UNCHANGED <<t, frozen, data, learned, peeked, new>>
\* Also after enough wins: the gain may still be too small to tell from chance.
Keep == /\ phase = "scored" /\ phase' = "decided"
        /\ UNCHANGED <<t, live, prev, rival, wins, frozen, data, okd, learned, peeked, asked, new>>
Undo == /\ phase = "decided" /\ live # prev /\ live' = prev
        /\ UNCHANGED <<t, phase, prev, rival, wins, frozen, data, okd, learned, peeked, asked, new>>
NextPeriod == /\ phase = "decided" /\ t < Periods /\ t' = t + 1 /\ phase' = "forecast"
              /\ frozen' = {} /\ data' = "none"
              /\ rival' = (IF rival = None THEN new ELSE rival)
              /\ new' = (IF rival = None THEN new + 1 ELSE new)
              /\ UNCHANGED <<live, prev, wins, okd, learned, peeked, asked>>
Done == phase = "decided" /\ t = Periods /\ UNCHANGED vars
Next == Freeze \/ Arrive \/ Score \/ Switch \/ Keep \/ Undo \/ NextPeriod \/ Done
Spec == Init /\ [][Next]_vars /\ WF_vars(Next)
(* What must always hold *)
NoPeeking    == ~peeked                          \* no forecast is written after its answers are known
NoBadData    == "bad" \notin learned             \* a broken file never changes a score
LiveIsVetted == live \in okd /\ prev \in okd     \* what is live, or can be gone back to, went through the gate
OwnerAsked   == asked                            \* nothing went live without the owner
Earned       == [][live' # live => (live' = prev \/ wins >= Wins)]_vars
Finishes     == <>(t = Periods /\ phase = "decided")
=============================================================================
