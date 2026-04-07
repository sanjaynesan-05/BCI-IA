export class BrainInsights {
    static generateInsights(powers) {
        // powers: { delta, theta, alpha, beta, gamma } -> relative % (0-100)
        let maxBand = '';
        let maxVal = -1;
        for (const [band, val] of Object.entries(powers)) {
            if (val > maxVal) {
                maxVal = val;
                maxBand = band;
            }
        }

        let interpretation = '';
        switch (maxBand) {
            case 'delta':
                interpretation = 'Dominant Delta waves detected. This indicates deep sleep, restorative states, or unconsciousness.';
                break;
            case 'theta':
                interpretation = 'Dominant Theta waves detected. This suggests a drowsy, meditative, or deeply relaxed state. Often associated with creativity or light sleep.';
                break;
            case 'alpha':
                interpretation = 'Dominant Alpha waves detected. This indicates a relaxed, calm, but alert state. Typical of resting with eyes closed.';
                break;
            case 'beta':
                interpretation = 'Dominant Beta waves detected. This suggests active thinking, high focus, or problem-solving. Can also indicate stress or excitement.';
                break;
            case 'gamma':
                interpretation = 'Dominant Gamma waves detected. This indicates complex cognitive processing, high-level information binding, and extreme alertness.';
                break;
            default:
                interpretation = 'Unable to determine dominant state.';
        }

        // Secondary insight
        let secondary = '';
        if (maxBand !== 'beta' && maxBand !== 'gamma' && powers.beta < 15 && powers.gamma < 10) {
            secondary = 'Low Beta/Gamma suggests very low cognitive load.';
        } else if ((maxBand === 'beta' || maxBand === 'gamma') && (powers.alpha < 10)) {
            secondary = 'Suppressed Alpha confirms high active engagement or tension.';
        }

        return {
            dominant: maxBand,
            dominantPercentage: maxVal.toFixed(1),
            insight: interpretation,
            secondary: secondary
        };
    }
}
