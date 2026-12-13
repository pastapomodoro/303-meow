#pragma once
#include <cmath>

// tanh() con antialiasing ADAA di primo ordine: invece di valutare la curva nel
// punto se ne prende il valore medio fra due campioni,
//     y[n] = ( F(x[n]) - F(x[n-1]) ) / ( x[n] - x[n-1] ),   F' = tanh
// Rif. Parker, Zavalishin, Le Bivic, DAFx-16.
class AdaaTanh
{
public:
    void reset()
    {
        xPrev = 0.0;
        fPrev = 0.0;   // antiderivative(0) == 0
    }

    double process (double x)
    {
        const double F  = antiderivative (x);
        const double dx = x - xPrev;

        // A campioni quasi uguali il rapporto e' 0/0: vale il punto medio.
        const double y = (std::abs (dx) < 1.0e-5)
                       ? std::tanh (0.5 * (x + xPrev))
                       : (F - fPrev) / dx;

        xPrev = x;
        fPrev = F;
        return y;
    }

private:
    // ln(cosh(x)), scritta cosi' per non andare in overflow.
    static double antiderivative (double x)
    {
        const double a = std::abs (x);
        return a + std::log1p (std::exp (-2.0 * a)) - 0.69314718055994531;
    }

    double xPrev = 0.0;
    double fPrev = 0.0;
};

// Passa-basso a un polo.
class OnePoleLP
{
public:
    void prepare (double sampleRate, double cutoffHz)
    {
        sr = sampleRate;
        setCutoff (cutoffHz);
        reset();
    }

    void setCutoff (double cutoffHz)
    {
        const double fc = (cutoffHz < 10.0)      ? 10.0
                        : (cutoffHz > sr * 0.45) ? sr * 0.45
                                                 : cutoffHz;
        coeff = 1.0 - std::exp (-2.0 * 3.14159265358979323846 * fc / sr);
    }

    void  reset()            { z = 0.0; }
    double process (double x)
    {
        z += coeff * (x - z);
        return z;
    }

private:
    double sr    = 44100.0;
    double coeff = 1.0;
    double z     = 0.0;
};
