#===============================================================================
# X-Item Quest Mechanics
#===============================================================================
# Shared infrastructure for the 7 "X-Item" battle-training quests (Quest87-93,
# Plugins/MQS/004_Quest_Data.rb) - one custom DBK Midbattle action per quest's
# tracked stat, plus the shared trainer level-scaling hook.
#===============================================================================

# Used by ROCCO_CRIT_TRACKER_* (Quest93 "Vom Glück geküsst"): carries the
# in-battle critical-hit tally out into a normal Game Variable once the battle
# ends, since DBK's own battle.midbattleVariable doesn't survive past the
# battle itself.
MidbattleHandlers.add(:midbattle_triggers, "copyVariableToGameVar",
  proc { |battle, idxBattler, idxTarget, params|
    $game_variables[params] = battle.midbattleVariable
    PBDebug.log("     'copyVariableToGameVar': game variable #{params} set to #{battle.midbattleVariable}")
  }
)

# "copyVariableAtLeast" => [Game-Variable, Mindestwert]: schreibt 1 in die
# Game-Variable, wenn battle.midbattleVariable den Mindestwert erreicht hat,
# sonst 0. Für Kämpfe, die mehr als einen Treffer verlangen (Finn 3/4, Mira
# 2/4, Nadja 3) - die Events prüfen nur auf ">= 1".
MidbattleHandlers.add(:midbattle_triggers, "copyVariableAtLeast",
  proc { |battle, idxBattler, idxTarget, params|
    var, min = params
    $game_variables[var] = (battle.midbattleVariable >= min) ? 1 : 0
    PBDebug.log("     'copyVariableAtLeast': #{battle.midbattleVariable} (needed #{min}) -> game variable #{var} = #{$game_variables[var]}")
  }
)

#-------------------------------------------------------------------------------
# Gemeinsamer Check für "AfterDamagingMove_player_repeat": DBK feuert diesen
# Trigger nach jeder Schadensattacke des Spielers einmal pro Ziel, und zwar
# AUCH wenn das Ziel dabei K.O. gegangen ist. Die DBK-Trigger
# "UserDealtDamage", "UserMoveResisted" und "UserDealtCriticalHit" feuern bei
# einem K.O. dagegen gar nicht (pbEffectivenessMessage bricht bei
# target.fainted? ab) - deshalb laufen Björn/Rocco/Mira jetzt hierüber.
# Liefert das getroffene gegnerische Ziel oder nil.
#-------------------------------------------------------------------------------
module XItemQuest
  module_function

  def hit_foe(battle, idxBattler, idxTarget)
    user   = battle.battlers[idxBattler]
    target = battle.battlers[idxTarget]
    return nil if !user || !target || !target.opposes?(user)
    ds = target.damageState
    return nil if ds.unaffected || ds.missed || ds.substitute
    return nil if ds.totalHPLost <= 0
    return target
  end
end

# Used by ROCCO_CRIT_TRACKER_* (Quest93 "Vom Glück geküsst"): zählt jeden
# Volltreffer des Spielers, auch den, der das Ziel besiegt.
MidbattleHandlers.add(:midbattle_triggers, "countCriticalHit",
  proc { |battle, idxBattler, idxTarget, params|
    target = XItemQuest.hit_foe(battle, idxBattler, idxTarget)
    next if !target || !target.damageState.critical
    battle.midbattleVariable += 1
    PBDebug.log("     'countCriticalHit': critical hit on #{target.pbThis} - crit ##{battle.midbattleVariable}")
  }
)

# Used by BJORN_POWER_TRACKER_* (Quest87 "Ein einziger Schlag"): checks the
# damage the player's move just dealt (damageState.totalHPLost, also über alle
# Treffer einer Mehrfachattacke) against the target's max HP. If it's at least
# `params` (a fraction, e.g. 0.5 = 50%) of the target's totalhp, marks success
# (battle.midbattleVariable = 1) so a paired "VariableOver_0" trigger can end
# the battle. Läuft über "AfterDamagingMove_player_repeat", damit auch ein
# Treffer zählt, der das Ziel besiegt.
MidbattleHandlers.add(:midbattle_triggers, "checkHitThreshold",
  proc { |battle, idxBattler, idxTarget, params|
    target = XItemQuest.hit_foe(battle, idxBattler, idxTarget)
    next if !target || target.totalhp <= 0
    ratio = target.damageState.totalHPLost.to_f / target.totalhp
    if ratio >= params
      PBDebug.log("     'checkHitThreshold': hit for #{(ratio * 100).round(1)}% of #{target.pbThis}'s max HP (needed #{(params * 100).round}%) - success")
      battle.midbattleVariable = 1
    end
  }
)

# Used by FINN_INITIATIVE_TRACKER_* (Quest89 "..."): whenever a foe battler
# faints, checks whether it was still in its very first round on the field.
# Essentials zählt turnCount zu Beginn jeder Angriffsphase hoch - ein Pokémon,
# das in seiner ersten Runde fällt, hat also turnCount 1 (oder 0, wenn es erst
# mitten in der Runde eingewechselt wurde). Counts as a clean, immediate
# knockout and increments battle.midbattleVariable, so a paired
# "VariableOver_N" trigger can end the battle once enough of these land.
MidbattleHandlers.add(:midbattle_triggers, "checkFirstStrikeKO",
  proc { |battle, idxBattler, idxTarget, params|
    fainted = battle.battlers[idxBattler]
    next if !fainted
    if fainted.turnCount <= 1
      battle.midbattleVariable += 1
      PBDebug.log("     'checkFirstStrikeKO': #{fainted.pbThis} fainted in its first round on the field - clean KO ##{battle.midbattleVariable}")
    end
  }
)

# Used by MIRA_RESISTANCE_TRACKER_* (Quest90 "Stärker als jede Abwehr"): zählt,
# wenn eine nicht sehr effektive Attacke des Spielers das Ziel trotzdem besiegt.
MidbattleHandlers.add(:midbattle_triggers, "checkResistedKO",
  proc { |battle, idxBattler, idxTarget, params|
    target = XItemQuest.hit_foe(battle, idxBattler, idxTarget)
    next if !target || !target.fainted?
    next if !Effectiveness.not_very_effective?(target.damageState.typeMod)
    battle.midbattleVariable += 1
    PBDebug.log("     'checkResistedKO': #{target.pbThis} fainted to a resisted hit - clean overpower ##{battle.midbattleVariable}")
  }
)

# Used by MIRA_RESISTANCE_TRACKER_3/4 (Quest90 "Stärker als jede Abwehr"):
# same idea as "checkResistedKO", but additionally requires that the player's
# OWN attacking Pokémon has a type weakness against the target - i.e. you
# can't just send out something neutral and click a resisted coverage move,
# you have to fight from a real type disadvantage and still win. Uses
# Effectiveness.super_effective_type? (core, verified) checking each of the
# target's types against the attacker's types.
MidbattleHandlers.add(:midbattle_triggers, "checkResistedKOWithWeakness",
  proc { |battle, idxBattler, idxTarget, params|
    user   = battle.battlers[idxBattler]
    target = XItemQuest.hit_foe(battle, idxBattler, idxTarget)
    next if !user || !target || !target.fainted?
    next if !Effectiveness.not_very_effective?(target.damageState.typeMod)
    weak = target.pbTypes.any? { |t| Effectiveness.super_effective_type?(t, *user.pbTypes) }
    if weak
      battle.midbattleVariable += 1
      PBDebug.log("     'checkResistedKOWithWeakness': #{user.pbThis} (weak to #{target.pbThis}'s types) still overpowered it despite resistance - clean overpower ##{battle.midbattleVariable}")
    end
  }
)

# Used by ROSE_ENDURANCE_TRACKER_3 / FALK_RESILIENCE_TRACKER_3: läuft auf
# "BattlerHPReduced_player_repeat" (jeder KP-Verlust eines eigenen Pokémon,
# inklusive K.O., Gift, Wetter, Rückstoß). Sobald die KP bei 50% oder darunter
# liegen, wird battle.midbattleVariable dauerhaft 0. `params` ist der Text,
# der beim ersten Mal angezeigt wird.
MidbattleHandlers.add(:midbattle_triggers, "checkHPAboveHalf",
  proc { |battle, idxBattler, idxTarget, params|
    battler = battle.battlers[idxBattler]
    next if !battler || battle.midbattleVariable == 0 || battle.decision > 0
    next if battler.hp * 2 > battler.totalhp
    battle.midbattleVariable = 0
    PBDebug.log("     'checkHPAboveHalf': #{battler.pbThis} dropped to #{battler.hp}/#{battler.totalhp} HP - failed")
    battle.pbDisplay(params) if params.is_a?(String)
  }
)

# Used by FINN_INITIATIVE_TRACKER_2/4 (Quest89 "Der erste Schlag zählt"):
# sets the Trick Room field duration directly, without needing anyone to
# actually use the move. `params` is the duration in rounds - set high
# (e.g. 99) so it can't run out mid-fight in a short training battle.
MidbattleHandlers.add(:midbattle_triggers, "setTrickRoom",
  proc { |battle, idxBattler, idxTarget, params|
    battle.field.effects[PBEffects::TrickRoom] = params
    PBDebug.log("     'setTrickRoom': Trick Room duration set to #{params}")
  }
)

# Used by NADJA_ACCURACY_TRACKER_1/2/4 (Quest92 "..."): DBK's own "AfterMove"
# trigger (verified in [001] Midbattle Overwrites.rb, pbEffectsAfterMove) fires
# for every move regardless of hit or miss, via the same pbDeluxeTriggers pipe
# as RoundStartCommand. This checks Battle::DamageState#missed on the target
# and, if the player's hit missed, zeroes out battle.midbattleVariable (which
# starts at 1 via a paired "RoundStartCommand_1_player" => {"setVariable"=>1}).
# Ist `params` ein Text, wird er beim Fehlschlag angezeigt und der Kampf sofort
# als Abbruch (3) beendet - so wie Nadja es im Event ankündigt.
MidbattleHandlers.add(:midbattle_triggers, "checkNoMiss",
  proc { |battle, idxBattler, idxTarget, params|
    target = battle.battlers[idxTarget]
    next if !target || battle.decision > 0
    if target.damageState.missed
      battle.midbattleVariable = 0
      PBDebug.log("     'checkNoMiss': a hit against #{target.pbThis} missed - streak broken")
      if params.is_a?(String)
        battle.pbDisplay(params)
        battle.decision = 3
      end
    end
  }
)

# Used by NADJA_ACCURACY_TRACKER_3 (Quest92 "..."): same "AfterMove" trigger as
# "checkNoMiss", but additionally requires the move just used to be a genuinely
# risky one (accuracy 1-99, via Battler#lastMoveUsed + GameData::Move). Counts
# up on a hit with a risky move, resets to 0 on any miss OR any move that
# wasn't risky (i.e. must be risky hits in a row, not just risky hits overall).
MidbattleHandlers.add(:midbattle_triggers, "checkRiskyMoveStreak",
  proc { |battle, idxBattler, idxTarget, params|
    user = battle.battlers[idxBattler]
    target = battle.battlers[idxTarget]
    next if !user || !target
    move_data = user.lastMoveUsed ? GameData::Move.try_get(user.lastMoveUsed) : nil
    risky = move_data && move_data.accuracy > 0 && move_data.accuracy < 100
    if target.damageState.missed || !risky
      battle.midbattleVariable = 0
      PBDebug.log("     'checkRiskyMoveStreak': streak broken (missed=#{target.damageState.missed}, risky=#{risky})")
    else
      battle.midbattleVariable += 1
      PBDebug.log("     'checkRiskyMoveStreak': risky hit landed - streak ##{battle.midbattleVariable}")
    end
  }
)

#===============================================================================
# The X-Item quest trainers (Björn/Rose/Finn/Mira/Falk/Nadja/Rocco - Quest87-93)
# are always exactly 5 levels below the player's current party average, so the
# challenge stays roughly appropriate no matter when the player takes it on.
# Add more names here as the other quests get built out.
#===============================================================================
SCALED_TRAINER_NAMES = ["Björn", "Rose", "Rocco", "Finn", "Mira", "Falk", "Nadja"]

EventHandlers.add(:on_trainer_load, :x_item_quest_trainers, proc { |trainer|
  next if !trainer || !SCALED_TRAINER_NAMES.include?(trainer.name)
  party = $player.pokemon_party   # ohne Eier, die zählen sonst als Level 1
  next if party.empty?
  avg_level = (party.sum { |pkmn| pkmn.level }.to_f / party.length).round
  target_level = [avg_level - 5, 1].max
  trainer.party.each { |pkmn| pkmn.level = target_level }
})
