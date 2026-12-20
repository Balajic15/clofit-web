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
        <li>That photo goes only to our server, which has an AI service dress you in the garment. We delete it as soon as your look is made, and always within 30 minutes. Your phone never sends it anywhere else.</li>
        <li>To try on your own clothes, you also choose a photo of the clothing. It goes the same way as your photo, and is deleted the same way.</li>
        <li>When a shop adds an item, the shop’s phone cuts out the clothing and removes any face, skin and hair. Only that cut-out is sent, to be read by Google’s Gemini.</li>
        <li>We keep your email, a scrambled form of your password, and the clothes and looks you save.</li>
        <li>You can delete your account and everything in it at any time.</li>
      </ul>

      <h2 class="h-s">Your photo and the try-on</h2>
      <p class="body">There is no live camera in the app. You take a full-body photo with your phone’s camera app, or choose one, after agreeing on the consent screen. Your phone first checks that a whole person is in it, with Google’s MediaPipe running on your phone.</p>
      <p class="body">Then your phone sends the photo to our server only. Our server keeps it in a private store while an AI try-on service dresses you in the garment, and deletes it as soon as that is done (or fails). The picture of you wearing the garment is kept on our server only until your phone has fetched it, and at most 15 minutes. Anything left over is deleted automatically within 30 minutes. On shop tablets, everything is deleted 90 seconds after the tablet was last used.</p>
      <p class="body">The try-on service we use is Photoroom’s Virtual Try-On, a paid service. Our server sends it your photo and the garment picture, and gets back the picture of you wearing it. Photoroom states that it doesn’t save the images processed through its API. We use no other try-on service and no free demo services. We will update this page if this changes.</p>
      <p class="body">The result is made by AI: it keeps your face, pose and background, but small details can differ from real life, and it is not a guarantee of fit.</p>
      <p class="body">Your photo and the results also stay in your phone’s memory while you browse, so you can try other garments without a new photo, and are gone when you leave or close the page, unless you save a picture to your phone.</p>

      <h2 class="h-s">Clothing photos</h2>
      <p class="body">To try on your own clothes, you choose a photo of the clothing, such as a shop’s product photo or a screenshot. Your phone sends it with your photo to our server, which sends both to Photoroom; it is deleted with your photo, as described above. Use a photo of the clothing alone, or one you have the right to use.</p>
      <p class="body">When a shop adds an item, the clothing is cut out on the shop’s phone. The cut-out goes through our server to Google’s Gemini, which says what kind of garment it is. Our server does not store the cut-out. We use Gemini’s free plan, and on that plan Google may use what it receives to improve its products.</p>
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
      <p class="body">Google MediaPipe (checking photos, on your phone), Google Gemini (reading clothing cut-outs), Photoroom (dressing you in the garment), MongoDB Atlas (our database), and AWS and Render (our servers). Fonts come from Google Fonts.</p>
    </main>
  `,
  styles: `
    .policy ul { margin: 0; padding-left: 22px; display: flex; flex-direction: column; gap: 6px; }
    .policy h2 { margin-top: 12px; }
  `,
})
export class PrivacyPage {
  readonly version = '2026-12-20d';
}
