#===============================================================================
# Chrono Toxel: like the normal Toxel, its nature decides which Toxtricity it
# becomes. Form 2 evolves into the Chrono Amped form (2), form 3 into the Chrono
# Low Key form (3), because the form number is kept on evolution. Both Toxel
# forms look the same. Forms 0/1 (normal Toxel) are left alone.
#===============================================================================
module ChronoriaRegionalEvolutions
  # Same natures as in the TOXEL rule in Scripts.rxdata
  LOW_KEY_NATURES = [:LONELY, :BOLD, :RELAXED, :TIMID, :SERIOUS, :MODEST, :MILD,
                     :QUIET, :BASHFUL, :CALM, :GENTLE, :CAREFUL]
end

# register replaces the whole hash, so keep the existing creation rule.
chronoria_toxel_handlers = {
  "getForm" => proc { |pkmn|
    next if pkmn.form_simple < 2
    next (ChronoriaRegionalEvolutions::LOW_KEY_NATURES.include?(pkmn.nature_id)) ? 3 : 2
  }
}
chronoria_toxel_creation = MultipleForms.getFunction(:TOXEL, "getFormOnCreation")
chronoria_toxel_handlers["getFormOnCreation"] = chronoria_toxel_creation if chronoria_toxel_creation
MultipleForms.register(:TOXEL, chronoria_toxel_handlers)
