import { useState } from 'react'
import { SeoHead } from '../components/SeoHead'
import { Galaxy } from '../components/home/Galaxy'
import { HowItWorks } from '../components/home/HowItWorks'
import { ReaderJourney } from '../components/home/ReaderJourney'
import { StarField } from '../components/home/StarField'
import { useTranslation } from '../hooks/useTranslation'
import '../styles/home.css'

export function HomePage() {
  const { t } = useTranslation()
  /** "Pause motion": nothing on the page moves by itself, and the stars do not answer the pointer. */
  const [still, setStill] = useState(false)

  return (
    <div className="home-page theme-dark">
      <SeoHead title={t('home.hero.seoTitle')} description={t('home.hero.seoDescription')} />
      <StarField still={still} />
      <Galaxy still={still} onToggleMotion={() => setStill(s => !s)} />
      <section className="home-section" aria-labelledby="home-demo-heading">
        <ReaderJourney still={still}>
          <h2 className="home-heading" id="home-demo-heading">{t('home.demo.heading')}</h2>
          <p className="home-demo__intro">{t('home.demo.intro')}</p>
        </ReaderJourney>
      </section>
      <HowItWorks />
    </div>
  )
}
