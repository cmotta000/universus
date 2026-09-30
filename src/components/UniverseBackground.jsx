import { useEffect, useRef } from "react";
import "../styles/UniverseBackground.css";

export default function UniverseBackground({ children }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    let animationId;

    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);

    // Ajusta o tamanho do canvas com base na janela (sem loops de DOM)
    const handleResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };

    window.addEventListener("resize", handleResize);

    // 1. Estrelas estáticas piscando
    const layers = [
      { amount: 140, size: 1.0, maxAlpha: 0.6 },
      { amount: 80,  size: 1.8, maxAlpha: 0.8 },
      { amount: 40,  size: 2.6, maxAlpha: 1.0 },
    ];

    const staticStars = layers.flatMap((layer) =>
      Array.from({ length: layer.amount }, () => ({
        x: Math.random(),
        y: Math.random(),
        radius: Math.random() * layer.size + 0.3,
        alpha: Math.random() * layer.maxAlpha,
        twinkle: (Math.random() * 0.015 + 0.005) * (Math.random() < 0.5 ? 1 : -1),
      }))
    );

    // 2. Estrelas Cadentes em 45 graus com tempo caótico
    class ShootingStar {
      constructor() {
        this.reset();
      }

      reset() {
        this.x = Math.random() * (width * 1.2);
        this.y = Math.random() * (height * 0.3) - 100;
        this.length = Math.random() * 90 + 70;
        this.speed = Math.random() * 8 + 5;
        this.cooldown = Math.random() * 300 + 80;
        this.active = false;
      }

      update() {
        if (!this.active) {
          this.cooldown--;
          if (this.cooldown <= 0) this.active = true;
          return;
        }

        this.x -= this.speed;
        this.y += this.speed;

        if (this.x < -this.length || this.y > height + this.length) {
          this.active = false;
          this.reset();
        }
      }

      draw() {
        if (!this.active) return;

        const tailX = this.x + this.length;
        const tailY = this.y - this.length;

        const gradient = ctx.createLinearGradient(this.x, this.y, tailX, tailY);
        gradient.addColorStop(0, "rgba(255, 255, 255, 1)");
        gradient.addColorStop(0.25, "rgba(120, 140, 255, 0.6)");
        gradient.addColorStop(1, "rgba(255, 255, 255, 0)");

        ctx.beginPath();
        ctx.moveTo(this.x, this.y);
        ctx.lineTo(tailX, tailY);
        ctx.strokeStyle = gradient;
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(this.x, this.y, 2, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
      }
    }

    const shootingStars = Array.from({ length: 3 }, () => new ShootingStar());

    const animate = () => {
      ctx.clearRect(0, 0, width, height);

      // Renderizar estrelas estáticas
      staticStars.forEach((star) => {
        star.alpha += star.twinkle;
        if (star.alpha >= 1 || star.alpha <= 0.1) {
          star.twinkle *= -1;
        }

        ctx.beginPath();
        ctx.arc(
          star.x * width,
          star.y * height,
          star.radius,
          0,
          Math.PI * 2
        );
        ctx.fillStyle = `rgba(255, 255, 255, ${Math.max(0, star.alpha)})`;
        ctx.fill();
      });

      // Renderizar estrelas cadentes
      shootingStars.forEach((star) => {
        star.update();
        star.draw();
      });

      animationId = requestAnimationFrame(animate);
    };

    animate();

    return () => {
      window.removeEventListener("resize", handleResize);
      cancelAnimationFrame(animationId);
    };
  }, []);

  return (
    <div className="universe-container">
      <canvas ref={canvasRef} className="universe-canvas" />

      <div className="nebula nebula-1"></div>
      <div className="nebula nebula-2"></div>
      <div className="nebula nebula-3"></div>

      <div className="universe-content">{children}</div>
    </div>
  );
}