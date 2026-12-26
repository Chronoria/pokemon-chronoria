#===============================================================================
# Shared Mega Evolution: in Essentials a Mega form belongs to exactly one base
# form (UnmegaForm in the PBS files). Toxtricity has two base forms per Mega:
# Amped (0) and Low Key (1) share Mega form 4, the Chrono versions (2) and (3)
# share Mega form 5. The PBS entries name the Amped form; this script lets the
# Low Key form use the same Mega Evolution and restores it afterwards.
# Meowscarada: the gift Sprigatito already has form 1 (meant as the original once
# the Chrono form becomes form 0). Until then form 1 uses the Mega of form 0.
# When the Chrono form is added: set UnmegaForm = 1 in the PBS, delete the line.
#===============================================================================
module ChronoriaSharedMega
  # species => { base form without its own Mega => base form whose Mega it uses }
  FORMS = {
    :TOXTRICITY  => { 1 => 0, 3 => 2 },
    :MEOWSCARADA => { 1 => 0 }
  }

  def self.partner_form(species, form)
    forms = FORMS[species]
    return (forms) ? forms[form] : nil
  end
end

class Pokemon
  alias chronoria_shared_getMegaForm getMegaForm
  def getMegaForm
    ret = chronoria_shared_getMegaForm
    return ret if ret > 0
    partner = ChronoriaSharedMega.partner_form(@species, form_simple)
    return ret if partner.nil?
    GameData::Species.each do |data|
      next if data.species != @species || data.unmega_form != partner
      return data.form if data.mega_stone && hasItem?(data.mega_stone)
    end
    return ret
  end

  alias chronoria_shared_getUnmegaForm getUnmegaForm
  def getUnmegaForm
    ret = chronoria_shared_getUnmegaForm
    return ret if ret < 0 || @chronoria_premega_form.nil?
    partner = ChronoriaSharedMega.partner_form(@species, @chronoria_premega_form)
    return (partner == ret) ? @chronoria_premega_form : ret
  end

  alias chronoria_shared_makeMega makeMega
  def makeMega
    if !mega?
      old_form = form_simple
      partner = ChronoriaSharedMega.partner_form(@species, old_form)
      @chronoria_premega_form = (partner.nil?) ? nil : old_form
    end
    chronoria_shared_makeMega
  end

  alias chronoria_shared_makeUnmega makeUnmega
  def makeUnmega
    chronoria_shared_makeUnmega
    @chronoria_premega_form = nil
  end
end

class Battle::Battler
  # The Mega Stone of a shared Mega can't be knocked off or stolen either.
  alias chronoria_shared_unlosableItem? unlosableItem?
  def unlosableItem?(check_item)
    return true if chronoria_shared_unlosableItem?(check_item)
    return false if !check_item || @effects[PBEffects::Transform] || mega?
    partner = ChronoriaSharedMega.partner_form(@species, @form)
    return false if partner.nil?
    item_id = GameData::Item.get(check_item).id
    GameData::Species.each do |data|
      next if data.species != @species || data.unmega_form != partner
      return true if data.mega_stone == item_id
    end
    return false
  end
end
