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

# Used by BJORN_POWER_TRACKER_* (Quest87 "Ein einziger Schlag"): checks the
# damage the player's move JUST dealt (target.damageState.hpLost) against the
# target's max HP. If it's at least `params` (a fraction, e.g. 0.5 = 50%) of
# the target's totalhp, marks success (battle.midbattleVariable = 1) so a
# paired "VariableOver_0" trigger can end the battle. Only makes sense right
# after a "UserDealtDamage_player_repeat" trigger, since that's the only point
# damageState.hpLost reflects the hit that was just dealt.
MidbattleHandlers.add(:midbattle_triggers, "checkHitThreshold",
  proc { |battle, idxBattler, idxTarget, params|
    target = battle.battlers[idxTarget]
    next if !target || target.totalhp <= 0
    ratio = target.damageState.hpLost.to_f / target.totalhp
    if ratio >= params
      PBDebug.log("     'checkHitThreshold': hit for #{(ratio * 100).round(1)}% of #{target.pbThis}'s max HP (needed #{(params * 100).round}%) - success")
      battle.midbattleVariable = 1
    end
  }
)

# Used by FINN_INITIATIVE_TRACKER_* (Quest89 "..."): whenever a foe battler
# faints, checks whether it was still in its very first active round
# (turnCount == 0 - it was sent out and defeated before a single round even
# finished with it still alive). Counts as a clean, immediate knockout and
# increments battle.midbattleVariable, so a paired "VariableOver_N" trigger
# can end the battle once enough of these land.
MidbattleHandlers.add(:midbattle_triggers, "checkFirstStrikeKO",
  proc { |battle, idxBattler, idxTarget, params|
    fainted = battle.battlers[idxBattler]
    next if !fainted
    if fainted.turnCount == 0
      battle.midbattleVariable += 1
      PBDebug.log("     'checkFirstStrikeKO': #{fainted.pbThis} fainted before completing a single active round - clean KO ##{battle.midbattleVariable}")
    end
  }
)

# Used by MIRA_RESISTANCE_TRACKER_* (Quest90 "Stärker als jede Abwehr"): core
# Essentials already fires "UserMoveResisted" whenever the player's move hits
# despite being not very effective (verified in [001] Midbattle Overwrites.rb,
# pbEffectivenessMessage). This checks whether that same resisted hit also
# fainted the target - i.e. enough raw power to KO right through a type
# disadvantage - and if so increments battle.midbattleVariable.
MidbattleHandlers.add(:midbattle_triggers, "checkResistedKO",
  proc { |battle, idxBattler, idxTarget, params|
    target = battle.battlers[idxTarget]
    next if !target
    if target.fainted?
      battle.midbattleVariable += 1
      PBDebug.log("     'checkResistedKO': #{target.pbThis} fainted to a resisted hit - clean overpower ##{battle.midbattleVariable}")
    end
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
    user = battle.battlers[idxBattler]
    target = battle.battlers[idxTarget]
    next if !user || !target || !target.fainted?
    weak = target.pbTypes.any? { |t| Effectiveness.super_effective_type?(t, *user.pbTypes) }
    if weak
      battle.midbattleVariable += 1
      PBDebug.log("     'checkResistedKOWithWeakness': #{user.pbThis} (weak to #{target.pbThis}'s types) still overpowered it despite resistance - clean overpower ##{battle.midbattleVariable}")
    end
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
MidbattleHandlers.add(:midbattle_triggers, "checkNoMiss",
  proc { |battle, idxBattler, idxTarget, params|
    target = battle.battlers[idxTarget]
    next if !target
    if target.damageState.missed
      battle.midbattleVariable = 0
      PBDebug.log("     'checkNoMiss': a hit against #{target.pbThis} missed - streak broken")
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
  avg_level = ($player.party.sum { |pkmn| pkmn.level }.to_f / $player.party.length).round
  target_level = [avg_level - 5, 1].max
  trainer.party.each { |pkmn| pkmn.level = target_level }
})
