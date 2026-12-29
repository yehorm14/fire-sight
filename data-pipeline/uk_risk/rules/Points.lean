/-! Fire Sight: the adjustable-points rule.
base  : model score, 0 to 100
rows  : one (points, premises count) pair per category
Whole numbers only, so nothing depends on rounding. -/
namespace FireSight

def clamp (lo hi x : Int) : Int := max lo (min hi x)
def counted (n : Nat) : Int := (min n 3 : Nat)
def raw : List (Int × Nat) → Int
  | [] => 0
  | (p, n) :: rest => p * counted n + raw rest
def adj (rows : List (Int × Nat)) : Int := clamp (-15) 15 (raw rows)
def shown (base : Int) (rows : List (Int × Nat)) : Int := clamp 0 100 (base + adj rows)

theorem counted_nonneg (n : Nat) : 0 ≤ counted n := by unfold counted; omega

/-- The score never leaves 0 to 100, whatever anyone types in. -/
theorem shown_bounds (b : Int) (rows) : 0 ≤ shown b rows ∧ shown b rows ≤ 100 := by
  unfold shown clamp; omega

/-- Adjustments never move the score by more than 15 points. -/
theorem adj_bounds (rows) : -15 ≤ adj rows ∧ adj rows ≤ 15 := by
  unfold adj clamp; omega

theorem raw_zero (rows : List (Int × Nat)) (h : ∀ r ∈ rows, r.1 = 0) : raw rows = 0 := by
  induction rows with
  | nil => rfl
  | cons r rest ih =>
    obtain ⟨p, n⟩ := r
    have hp : p = 0 := h (p, n) (by simp)
    have hr := ih (fun r hr => h r (by simp [hr]))
    simp [raw, hp, hr]

/-- With every point at zero the reader sees exactly the model's score. -/
theorem no_points_no_change (b : Int) (hb : 0 ≤ b ∧ b ≤ 100) (rows : List (Int × Nat))
    (h : ∀ r ∈ rows, r.1 = 0) : shown b rows = b := by
  unfold shown adj clamp; rw [raw_zero rows h]; omega

/-- Same premises, points raised or equal in every category. -/
inductive Raised : List (Int × Nat) → List (Int × Nat) → Prop
  | nil : Raised [] []
  | cons {p q : Int} {n : Nat} {xs ys} : p ≤ q → Raised xs ys → Raised ((p, n) :: xs) ((q, n) :: ys)

theorem raw_mono {xs ys} (h : Raised xs ys) : raw xs ≤ raw ys := by
  induction h with
  | nil => exact Int.le_refl _
  | cons hpq _ ih =>
    rename_i n _ _ _
    have := Int.mul_le_mul_of_nonneg_right hpq (counted_nonneg n)
    simp only [raw]; omega

/-- Raising a category's points never lowers any area's score. -/
theorem raising_never_lowers (b : Int) {xs ys} (h : Raised xs ys) : shown b xs ≤ shown b ys := by
  have := raw_mono h
  unfold shown adj clamp; omega

/-- A higher model score never ends up below a lower one with the same adjustments. -/
theorem keeps_order (a b : Int) (h : a ≤ b) (rows) : shown a rows ≤ shown b rows := by
  unfold shown clamp; omega

/-- When no cap bites, the listed parts add up to the number shown. -/
theorem parts_add_up (b : Int) (rows) (h1 : -15 ≤ raw rows ∧ raw rows ≤ 15)
    (h2 : 0 ≤ b + raw rows ∧ b + raw rows ≤ 100) : shown b rows = b + raw rows := by
  unfold shown adj clamp; omega

/-- Made-up settings to test other programs with: [score, points per type, shops per type, what must be shown]. -/
def examples : Nat → Nat → List String
  | 0, _ => []
  | k + 1, seed =>
    let next := fun x => (x * 1103515245 + 12345) % 2147483648
    let draw := fun (x size : Nat) => (x / 65536) % size
    let s := (List.range 9).foldl (fun (acc : List Nat) _ => next (acc.headD seed) :: acc) []
    let score := draw (s.getD 0 0) 101
    let points := (List.range 4).map fun i => (draw (s.getD (i + 1) 0) 11 : Int) - 5
    let shops := (List.range 4).map fun i => draw (s.getD (i + 5) 0) 6
    s!"[{score},{points},{shops},{shown score (points.zip shops)}]" :: examples k (s.headD seed)

#eval IO.println ("[" ++ ",\n".intercalate (examples 400 2026) ++ "]")
end FireSight
