import { useState } from 'react'
import { SeoHead } from '../components/SeoHead'
import { Closing } from '../components/home/Closing'
import { Galaxy } from '../components/home/Galaxy'
import { AssistantMap } from '../components/home/AssistantMap'
import { HowItWorks, ReaderTools, ShortAnswers } from '../components/home/HowItWorks'
import { useTranslation } from '../hooks/useTranslation'
import '../styles/home.css'

export function HomePage() {
  const { t } = useTranslation()
  const [still, setStill] = useState(false)

  return (
    <>
      <SeoHead title={t('home.hero.seoTitle')} description={t('home.hero.seoDescription')} />
      <Galaxy still={still} onToggleMotion={() => setStill(s => !s)} />
      <div className="home-page">
        <AssistantMap />
        <HowItWorks />
        <ReaderTools />
        <ShortAnswers />
        <Closing />
      </div>
    </>
  )
}
