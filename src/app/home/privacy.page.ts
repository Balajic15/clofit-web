import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Icon } from '../ui/icons';

/**
 * Privacy policy, written from what the app actually does.
 * The bracketed parts are for the app's owner to fill in, and a lawyer should read it before launch.
 */
@Component({
  selector: 'app-privacy',
  imports: [RouterLink, Icon],
  template: `
    <main class="screen bg-steel policy">
      <div class="row"><a class="icon-btn" routerLink="/" aria-label="Back"><app-icon name="back" /></a></div>
      <h1 class="h-l">Privacy policy</h1>
      <p class="small">Version {{ version }} · Run by [YOUR NAME OR BUSINESS] · Contact: [YOUR CONTACT EMAIL]</p>

      <h2 class="h-s">The short version</h2>
      <ul class="body">
        <li>The app never films you: there is no live camera. To try clothes on, you take or choose one full-body photo.</li>
        <li>That photo goes to free AI demos on Hugging Face to dress you and make you 3D: through our server, which does not keep it, or from your phone directly if our server is busy.</li>
        <li>For a clothing photo, your phone cuts out the clothing and removes any face, skin and hair. Only that cut-out is sent, to be read by Google’s Gemini. We do not keep it.</li>
        <li>We keep your email, a scrambled form of your password, and the clothes and looks you save.</li>
        <li>You can delete your account and everything in it at any time.</li>
      </ul>

      <h2 class="h-s">Your photo and the 360° look</h2>
      <p class="body">There is no live camera in the app. You take a full-body photo with your phone’s camera app, or choose one, after agreeing on the consent screen. Your phone first checks that a whole person is in it, with Google’s MediaPipe running on your phone.</p>
      <p class="body">Then your photo and the garment’s picture go to FASHN’s free try-on demo on Hugging Face, which sends back a picture of you wearing the garment. Your phone removes the background, and that picture goes to Stability AI’s free 3D demo on Hugging Face, which sends back a 3D model you can turn. Normally these go through our server, which passes them on with CloFit’s Hugging Face account and does not store them. If our server is busy or its daily allowance is used up, your phone sends them to the same demos directly. FASHN, Stability AI and Hugging Face’s own terms and privacy policies cover what they do with what they receive.</p>
      <p class="body">Your photo and the results stay in your phone’s memory while you browse, so you can try other garments without a new photo, and are gone when you leave or close the page, unless you save a picture to your phone.</p>

      <h2 class="h-s">Clothing photos</h2>
      <p class="body">When you add a clothing photo, the clothing is cut out on your phone. The cut-out goes through our server to Google’s Gemini, which says what kind of garment it is. Our server does not store the cut-out. We use Gemini’s free plan, and on that plan Google may use what it receives to improve its products.</p>
      <p class="body">If you save a look, we keep a small picture of the cloth (at most 512 × 512 pixels), its details and the name you give it. Never a picture of a person. For clothes we also keep the cut-out of the garment, so it can be put on your photo.</p>

      <h2 class="h-s">Accounts</h2>
      <p class="body">We keep your email address, a scrambled (hashed) form of your password, whether you are a customer or a shop, and which version of the consent screen you accepted and when. Your chats with the helper are kept for 30 days and then deleted.</p>

      <h2 class="h-s">Order requests in shops</h2>
      <p class="body">When you send a shop an order request, we keep your name, phone number, the item, size and price so the shop can answer you. You do not need an account. The shop can see these details. They are deleted 90 days after you send the request, or sooner if the shop deletes its account. Payment happens at the shop, not in this app.</p>
      <p class="body">Shop tablets keep nothing about you, and forget your photo and details after 90 seconds without use.</p>

      <h2 class="h-s">Saving pictures</h2>
      <p class="body">Pictures you save are saved only to your phone. The app has no sharing buttons.</p>

      <h2 class="h-s">Who can use the app</h2>
      <p class="body">Adults only, trying clothes on themselves. Innerwear, swimwear and see-through clothing cannot be tried on.</p>

      <h2 class="h-s">Your choices</h2>
      <p class="body">Delete any saved look, or delete your whole account from “Saved looks”. Deleting your account removes your clothes, cloth pictures, looks and chats, and for a shop, its items and order requests. To ask about your data, write to [YOUR CONTACT EMAIL].</p>

      <h2 class="h-s">Services we use</h2>
      <p class="body">Google MediaPipe (checking photos, on your phone), Google Gemini (reading clothing cut-outs), FASHN and Stability AI demos on Hugging Face (dressing you and making you 3D), MongoDB Atlas (our database), and AWS and Render (our servers). Fonts come from Google Fonts.</p>
    </main>
  `,
  styles: `
    .policy ul { margin: 0; padding-left: 22px; display: flex; flex-direction: column; gap: 6px; }
    .policy h2 { margin-top: 12px; }
  `,
})
export class PrivacyPage {
  readonly version = '2026-12-20';
}
