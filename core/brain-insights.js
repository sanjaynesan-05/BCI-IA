export class BrainInsights {
    static generateInsights(powers) {
        let maxBand = '';
        let maxVal = -1;
        let secondMaxBand = '';
        let secondMaxVal = -1;

        for (const [band, val] of Object.entries(powers)) {
            if (val > maxVal) {
                secondMaxVal = maxVal;
                secondMaxBand = maxBand;
                maxVal = val;
                maxBand = band;
            } else if (val > secondMaxVal) {
                secondMaxVal = val;
                secondMaxBand = band;
            }
        }

        let interpretation = '';
        let targetInsight = '';

        switch (maxBand) {
            case 'delta':
                interpretation = 'Dominant Delta → Deep sleep, restorative states, or unconsciousness.';
                targetInsight = 'Not suitable for cognitive tasks. Pure rest state.';
                break;
            case 'theta':
                interpretation = 'Dominant Theta → Drowsy, meditative, or deeply relaxed state.';
                targetInsight = 'High creativity potential, low active logical focus.';
                break;
            case 'alpha':
                interpretation = 'Dominant Alpha → Relaxed mental state / Calm focus.';
                targetInsight = 'Suitable for learning / relaxed focus. Not in high stress condition.';
                break;
            case 'beta':
                interpretation = 'Dominant Beta → Active thinking / high focus / engagement.';
                targetInsight = 'High cognitive processing active. Potential for stress if sustained.';
                break;
            case 'gamma':
                interpretation = 'Dominant Gamma → Complex cognitive processing / high alertness.';
                targetInsight = 'Maximum cognitive load / peak information binding.';
                break;
            default:
                interpretation = 'Unable to determine dominant state.';
        }
        
        let comparisonInsight = '';
        if (maxBand && secondMaxBand) {
            const diff = (maxVal - secondMaxVal).toFixed(1);
            comparisonInsight = `${maxBand.toUpperCase()} activity dominates ${secondMaxBand.toUpperCase()} by ${diff}%, reinforcing a ${maxBand} phase.`;
        }

        let secondary = '';
        if (maxBand !== 'beta' && maxBand !== 'gamma' && powers.beta < 15 && powers.gamma < 10) {
            secondary = 'Low Beta/Gamma confirms low cognitive load.';
        } else if ((maxBand === 'beta' || maxBand === 'gamma') && (powers.alpha < 10)) {
            secondary = 'Suppressed Alpha confirms high active engagement or tension.';
        }

        return {
            dominant: maxBand,
            dominantPercentage: maxVal.toFixed(1),
            insight: interpretation,
            secondary: secondary,
            comparisonInsight: comparisonInsight,
            targetInsight: targetInsight
        };
    }
}
